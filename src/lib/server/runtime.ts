import { randomBytes } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { dev } from '$app/env';
import { PORT } from '$app/env/private';
import { DEV_PORT } from '../config';

/** The port this process serves on. */
export const SERVE_PORT = dev ? DEV_PORT : PORT;

/** Made fresh at every start; the Stop shortcut reads it from .run/, the page gets it from its load. */
export const SHUTDOWN_TOKEN = randomBytes(32).toString('hex');

const RUN_DIR = path.resolve('.run');

export async function writeRunFiles(): Promise<void> {
	await mkdir(RUN_DIR, { recursive: true });
	await writeFile(path.join(RUN_DIR, 'server.pid'), String(process.pid));
	await writeFile(path.join(RUN_DIR, 'shutdown-token'), SHUTDOWN_TOKEN);
}

export async function removeRunFiles(): Promise<void> {
	await rm(path.join(RUN_DIR, 'server.pid'), { force: true });
	await rm(path.join(RUN_DIR, 'shutdown-token'), { force: true });
}
