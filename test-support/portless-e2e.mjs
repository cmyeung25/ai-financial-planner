import { spawn, spawnSync } from "node:child_process";
import { request as httpRequest } from "node:http";
import { connect as netConnect } from "node:net";
import { gunzipSync } from "node:zlib";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temporaryRoot = path.join(projectRoot, ".test-data");

function commandOutput(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", windowsHide: true });
  if (result.error || result.status !== 0) {
    throw new Error("Could not run " + command + " " + args.join(" ") + ": " + (result.error?.message ?? result.stderr ?? "exit " + result.status));
  }
  return result.stdout.trim();
}

function resolvePortlessRuntime() {
  const roamingAppData = process.env.APPDATA;
  const cliCandidates = [
    process.env.PORTLESS_CLI,
    roamingAppData ? path.join(roamingAppData, "npm", "node_modules", "portless", "dist", "cli.js") : null
  ].filter(Boolean);
  const cliPath = cliCandidates.find((candidate) => existsSync(candidate));
  if (!cliPath) throw new Error("Portless CLI is unavailable. Set PORTLESS_CLI to the installed Portless dist/cli.js path.");

  let nodeCandidates = [process.env.PORTLESS_NODE].filter(Boolean);
  try {
    nodeCandidates.push(...commandOutput(process.platform === "win32" ? "where.exe" : "which", ["node"]).split(/\r?\n/u));
  } catch {
    // The explicit PORTLESS_NODE override remains usable when PATH lookup is unavailable.
  }
  for (const candidate of [...new Set(nodeCandidates)]) {
    const version = spawnSync(candidate, ["--version"], { encoding: "utf8", windowsHide: true });
    const match = version.stdout?.match(/^v(\d+)\./u);
    if (version.status === 0 && match && Number(match[1]) >= 24) return { cliPath, nodePath: candidate };
  }
  throw new Error("Portless requires Node.js 24 or later. Set PORTLESS_NODE to a Node 24 executable.");
}

function proxyRequest(hostname, proxyPort, url, options = {}) {
  const parsed = new URL(url);
  const headers = new Headers(options.headers ?? {});
  headers.set("host", hostname + ".localhost:" + proxyPort);
  headers.set("connection", "close");
  headers.set("accept-encoding", "gzip");
  const requestHeaders = Object.fromEntries(headers.entries());
  const timeoutMs = options.timeoutMs ?? 45_000;
  const requestPath = parsed.pathname + parsed.search;
  return new Promise((resolve, reject) => {
    let settled = false;
    let receivedBytes = 0;
    let responseLength = null;
    let status = null;
    let responseEnded = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      callback(value);
    };
    const deadline = setTimeout(() => {
      const error = new Error("Portless request timed out after " + timeoutMs + "ms: " + (options.method ?? "GET") + " " + requestPath);
      request.destroy(error);
      finish(reject, error);
    }, timeoutMs);
    const request = httpRequest({
      hostname: "127.0.0.1",
      port: proxyPort,
      path: requestPath,
      method: options.method ?? "GET",
      headers: requestHeaders,
      agent: false
    }, (response) => {
      status = response.statusCode ?? null;
      responseLength = response.headers["content-length"] ?? null;
      const chunks = [];
      response.on("data", (chunk) => {
        chunks.push(chunk);
        receivedBytes += chunk.length;
      });
      response.on("end", () => {
        responseEnded = true;
        const normalizedHeaders = new Headers();
        for (const [name, value] of Object.entries(response.headers)) {
          if (value !== undefined) normalizedHeaders.set(name, Array.isArray(value) ? value.join(", ") : value);
        }
        let body = Buffer.concat(chunks);
        if (normalizedHeaders.get("content-encoding") === "gzip") {
          body = gunzipSync(body);
          normalizedHeaders.delete("content-encoding");
          normalizedHeaders.delete("content-length");
          normalizedHeaders.delete("transfer-encoding");
        }
        finish(resolve, new Response([204, 205, 304].includes(status) ? null : body, {
          status: status ?? 502,
          headers: normalizedHeaders
        }));
      });
      response.on("aborted", () => finish(reject, new Error(
        "Portless response was aborted: " + (options.method ?? "GET") + " " + requestPath +
        " (HTTP " + (status ?? "unknown") + ", received " + receivedBytes + " of " + (responseLength ?? "unknown") + " bytes)"
      )));
      response.on("close", () => {
        if (!responseEnded) finish(reject, new Error(
          "Portless response closed before completing: " + (options.method ?? "GET") + " " + requestPath +
          " (HTTP " + (status ?? "unknown") + ", received " + receivedBytes + " of " + (responseLength ?? "unknown") + " bytes)"
        ));
      });
    });
    request.on("error", (error) => finish(reject, new Error(
      error.message + " (" + (options.method ?? "GET") + " " + requestPath + ", HTTP " + (status ?? "none") +
      ", received " + receivedBytes + " of " + (responseLength ?? "unknown") + " bytes)"
    )));
    if (options.body !== undefined) request.write(options.body);
    request.end();
  });
}

function runPortlessList(nodePath, cliPath, env) {
  const result = spawnSync(nodePath, [cliPath, "list"], { cwd: projectRoot, env, encoding: "utf8", windowsHide: true });
  if (result.error || result.status !== 0) {
    throw new Error("Portless list failed before the E2E server could start: " + (result.error?.message ?? result.stderr ?? "exit " + result.status));
  }
  return result.stdout + result.stderr;
}

function waitForExitWithin(child, milliseconds) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve(true);
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      child.removeListener("exit", onExit);
      resolve(false);
    }, milliseconds);
    child.once("exit", onExit);
  });
}

async function stopOwnedProcessTree(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32" && child.pid) {
    const result = spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { encoding: "utf8", windowsHide: true });
    if (result.error || result.status !== 0) {
      throw new Error("Could not stop the task-owned Portless process tree: " + (result.error?.message ?? result.stderr ?? "exit " + result.status));
    }
    if (!(await waitForExitWithin(child, 5_000))) {
      throw new Error("The task-owned Portless process tree remained after targeted cleanup.");
    }
    return;
  }
  child.kill("SIGINT");
  let stopped = await waitForExitWithin(child, 5_000);
  if (!stopped) {
    child.kill("SIGTERM");
    stopped = await waitForExitWithin(child, 5_000);
  }
  if (!stopped) throw new Error("The task-owned Portless process did not stop after graceful and targeted cleanup attempts.");
}

function probeTcpListener(port) {
  return new Promise((resolve, reject) => {
    const socket = netConnect({ host: "127.0.0.1", port });
    socket.setTimeout(1_000);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      reject(new Error("Portless proxy TCP listener did not answer on 127.0.0.1:" + port + "."));
    });
    socket.once("error", (error) => {
      if (error.code === "ECONNREFUSED") resolve(false);
      else reject(new Error("Could not inspect Portless proxy port " + port + ": " + error.message));
    });
  });
}

async function waitForListener(port, child, getOutput, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error("Portless proxy exited before listening. " + getOutput());
    }
    if (await probeTcpListener(port)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Portless proxy did not listen on 127.0.0.1:" + port + ". " + getOutput());
}

async function waitForProxyPid(stateDirectory, child, getOutput, timeoutMs = 10_000) {
  const pidPath = path.join(stateDirectory, "proxy.pid");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error("Portless proxy exited before publishing its PID. " + getOutput());
    }
    try {
      const proxyPid = Number((await readFile(pidPath, "utf8")).trim());
      if (Number.isInteger(proxyPid) && proxyPid > 0) return proxyPid;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Portless proxy did not publish its PID after opening the listener. " + getOutput());
}

function spawnPortlessProxy(nodePath, cliPath, proxyPort, env) {
  const child = spawn(nodePath, [cliPath, "proxy", "start", "--foreground", "--no-tls", "-p", String(proxyPort)], {
    cwd: projectRoot,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  child.on("error", (error) => { output += error.message + "\n"; });
  return { child, getOutput: () => output };
}

function runPortlessPrune(nodePath, cliPath, env) {
  const result = spawnSync(nodePath, [cliPath, "prune"], { cwd: projectRoot, env, encoding: "utf8", windowsHide: true });
  if (result.error || result.status !== 0) {
    throw new Error("Could not clean the task-owned stale Portless route: " + (result.error?.message ?? result.stderr ?? "exit " + result.status));
  }
  return result.stdout + result.stderr;
}

function runPortlessAlias(nodePath, cliPath, args, env) {
  const result = spawnSync(nodePath, [cliPath, "alias", ...args], { cwd: projectRoot, env, encoding: "utf8", windowsHide: true });
  if (result.error || result.status !== 0) {
    throw new Error("Portless alias command failed: " + (result.error?.message ?? result.stderr ?? "exit " + result.status));
  }
  return result.stdout + result.stderr;
}

export async function startPortlessE2EDemo({ routeName, serverPath, dataPrefix, envOverrides = {}, prepareDataDirectory = null }) {
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(routeName)) throw new Error("Invalid Portless E2E route name.");
  if (!/^[a-z0-9-]+-$/u.test(dataPrefix)) throw new Error("Invalid isolated E2E data-directory prefix.");
  const { cliPath, nodePath } = resolvePortlessRuntime();
  const proxyPort = Number(process.env.NORTHSTAR_E2E_PORTLESS_PORT ?? "1457");
  if (!Number.isInteger(proxyPort) || proxyPort < 1 || proxyPort > 65535) throw new Error("PORTLESS proxy port must be a valid TCP port.");
  await mkdir(temporaryRoot, { recursive: true });
  const dataDirectory = await mkdtemp(path.join(temporaryRoot, dataPrefix));
  if (prepareDataDirectory !== null) {
    if (typeof prepareDataDirectory !== "function") throw new Error("prepareDataDirectory must be a function when provided.");
    await prepareDataDirectory(dataDirectory);
  }
  const stateDirectory = path.join(dataDirectory, ".portless-state");
  const hostname = routeName + ".localhost";
  const baseUrl = "http://" + hostname + ":" + proxyPort;
  const env = {
    ...process.env,
    ...envOverrides,
    PORTLESS_STATE_DIR: stateDirectory,
    PORTLESS_PORT: String(proxyPort),
    PORTLESS_HTTPS: "0",
    PORTLESS_SYNC_HOSTS: "0",
    NORTHSTAR_E2E_HTTP_DIAGNOSTICS: "1",
    NORTHSTAR_ADVISOR_PROVIDER: envOverrides.NORTHSTAR_ADVISOR_PROVIDER ?? "synthetic-local-fixture",
    NORTHSTAR_DATA_DIR: dataDirectory
  };
  const ownedAliases = new Set();

  let child;
  let proxyTask;
  let stderr = "";
  const launchApp = () => {
    child = spawn(nodePath, [cliPath, routeName, process.env.NORTHSTAR_E2E_APP_NODE ?? "node", serverPath], {
      cwd: projectRoot,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stderr += chunk; });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => { stderr += error.message + "\n"; });
    return child;
  };
  const waitForAppReady = async () => {
    const deadline = Date.now() + 15_000;
    let lastError;
    while (Date.now() < deadline) {
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error("Portless E2E server exited before becoming ready. " + stderr);
      }
      try {
        const response = await proxyRequest(routeName, proxyPort, baseUrl + "/");
        if (response.status === 200) {
          const routesAfterStart = runPortlessList(nodePath, cliPath, env);
          if (!routesAfterStart.includes(hostname)) throw new Error("Portless did not register the expected route " + hostname + ".");
          return;
        }
        lastError = new Error("Named route returned HTTP " + response.status + ".");
      } catch (error) {
        lastError = error;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error("Portless E2E route did not become ready at " + baseUrl + ". " + (lastError?.message ?? "startup timeout") + " " + stderr);
  };
  try {
    const routesBeforeStart = runPortlessList(nodePath, cliPath, env);
    if (routesBeforeStart.includes(hostname)) throw new Error("The stable E2E Portless route already exists: " + hostname + ". Stop only its identified owner before retrying.");
    if (await probeTcpListener(proxyPort)) {
      throw new Error("Port " + proxyPort + " is already listening. Inspect its owner in PortKiller before starting the E2E proxy.");
    }
    proxyTask = spawnPortlessProxy(nodePath, cliPath, proxyPort, env);
    await waitForListener(proxyPort, proxyTask.child, proxyTask.getOutput);
    const proxyPid = await waitForProxyPid(stateDirectory, proxyTask.child, proxyTask.getOutput);
    if (proxyPid !== proxyTask.child.pid) {
      throw new Error("The Portless proxy listener is not owned by this E2E runner; refusing to manage it.");
    }

    launchApp();
    await waitForAppReady();
    return {
            baseUrl,
            dataDirectory,
            child,
            async restartApp({ envOverrides: restartEnvOverrides = {} } = {}) {
              await stopOwnedProcessTree(child);
              let currentRoutes = runPortlessList(nodePath, cliPath, env);
              if (currentRoutes.includes(hostname)) {
                runPortlessPrune(nodePath, cliPath, env);
                currentRoutes = runPortlessList(nodePath, cliPath, env);
              }
              if (currentRoutes.includes(hostname)) throw new Error("The task-owned route remained registered after its server stopped: " + hostname);
              for (const [key, value] of Object.entries(restartEnvOverrides)) {
                for (const existingKey of Object.keys(env)) {
                  if (existingKey.toUpperCase() === key.toUpperCase()) delete env[existingKey];
                }
                env[key] = String(value);
              }
              launchApp();
              await waitForAppReady();
              return { child, serverOutput: stderr };
            },
            async registerAlias(aliasName, port) {
              if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(aliasName)) throw new Error("Invalid Portless alias name.");
              if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Portless alias port must be a valid TCP port.");
              const currentRoutes = runPortlessList(nodePath, cliPath, env);
              if (currentRoutes.includes(aliasName + ".localhost")) throw new Error("The Portless alias already exists: " + aliasName + ".localhost");
              if (!(await probeTcpListener(port))) throw new Error("Cannot alias a service that is not listening on port " + port + ".");
              runPortlessAlias(nodePath, cliPath, [aliasName, String(port)], env);
              const routesAfterAlias = runPortlessList(nodePath, cliPath, env);
              if (!routesAfterAlias.includes(aliasName + ".localhost")) throw new Error("Portless did not register alias " + aliasName + ".localhost");
              ownedAliases.add(aliasName);
            },
            async removeAlias(aliasName) {
              if (!ownedAliases.has(aliasName)) return;
              runPortlessAlias(nodePath, cliPath, ["--remove", aliasName], env);
              const routesAfterRemoval = runPortlessList(nodePath, cliPath, env);
              if (routesAfterRemoval.includes(aliasName + ".localhost")) throw new Error("Portless alias remained after removal: " + aliasName + ".localhost");
              ownedAliases.delete(aliasName);
            },
            async fetch(url, options) {
              try {
                return await proxyRequest(routeName, proxyPort, url, options);
              } catch (error) {
                throw new Error(error.message + "\nE2E app pid=" + child.pid + ", exitCode=" + child.exitCode + ", signal=" + child.signalCode + "\n" + stderr +
                  "\nE2E Portless proxy pid=" + proxyTask.child.pid + ", exitCode=" + proxyTask.child.exitCode + ", signal=" + proxyTask.child.signalCode + "\n" + proxyTask.getOutput());
              }
            },
            async fetchRoute(routeHostname, url, options) {
              try {
                return await proxyRequest(routeHostname, proxyPort, url, options);
              } catch (error) {
                throw new Error(error.message + "\nE2E route hostname=" + routeHostname + ".localhost, app pid=" + child.pid + ", proxy pid=" + proxyTask.child.pid + "\n" + stderr + "\n" + proxyTask.getOutput());
              }
            },
            async cleanup() {
              const failures = [];
              try { await stopOwnedProcessTree(child); } catch (error) { failures.push(error); }
              for (const aliasName of [...ownedAliases]) {
                try {
                  runPortlessAlias(nodePath, cliPath, ["--remove", aliasName], env);
                  const routesAfterRemoval = runPortlessList(nodePath, cliPath, env);
                  if (routesAfterRemoval.includes(aliasName + ".localhost")) throw new Error("Task-owned Portless alias remained after removal: " + aliasName + ".localhost");
                  ownedAliases.delete(aliasName);
                } catch (error) { failures.push(error); }
              }
              try {
                let routesAfterStop = runPortlessList(nodePath, cliPath, env);
                if (routesAfterStop.includes(hostname)) {
                  runPortlessPrune(nodePath, cliPath, env);
                  routesAfterStop = runPortlessList(nodePath, cliPath, env);
                }
                if (routesAfterStop.includes(hostname)) throw new Error("The task-owned Portless route remained after its process stopped: " + hostname);
              } catch (error) { failures.push(error); }
              try { await stopOwnedProcessTree(proxyTask.child); } catch (error) { failures.push(error); }
              try {
                if (await probeTcpListener(proxyPort)) throw new Error("A listener remains on the E2E proxy port after the owned proxy stopped; it was left untouched.");
              } catch (error) { failures.push(error); }
              if (failures.length === 0) {
                const resolvedData = path.resolve(dataDirectory);
                if (resolvedData.startsWith(path.resolve(temporaryRoot) + path.sep) && path.basename(resolvedData).startsWith(dataPrefix)) {
                  await rm(resolvedData, { recursive: true, force: true });
                }
              } else {
                throw new AggregateError(failures, "E2E service cleanup was incomplete; its isolated state was retained for inspection.");
              }
            }
          };
  } catch (error) {
    const cleanupFailures = [];
    if (child) {
      try { await stopOwnedProcessTree(child); } catch (cleanupError) { cleanupFailures.push(cleanupError); }
      try {
        let routesAfterStop = runPortlessList(nodePath, cliPath, env);
        if (routesAfterStop.includes(hostname)) {
          runPortlessPrune(nodePath, cliPath, env);
          routesAfterStop = runPortlessList(nodePath, cliPath, env);
        }
        if (routesAfterStop.includes(hostname)) throw new Error("Task-owned route remains: " + hostname);
      } catch (cleanupError) { cleanupFailures.push(cleanupError); }
    }
    if (proxyTask) {
      try { await stopOwnedProcessTree(proxyTask.child); } catch (cleanupError) { cleanupFailures.push(cleanupError); }
    }
    if (proxyTask) {
      try {
        if (await probeTcpListener(proxyPort)) throw new Error("A listener remains on the E2E proxy port after the owned proxy stopped; it was left untouched.");
      } catch (cleanupError) { cleanupFailures.push(cleanupError); }
    }
    if (cleanupFailures.length === 0) {
      const resolvedData = path.resolve(dataDirectory);
      if (resolvedData.startsWith(path.resolve(temporaryRoot) + path.sep) && path.basename(resolvedData).startsWith(dataPrefix)) {
        await rm(resolvedData, { recursive: true, force: true });
      }
    } else {
      throw new AggregateError([error, ...cleanupFailures], "E2E startup failed and owned-service cleanup needs inspection.");
    }
    throw error;
  }
}
