import type { Status } from './types';

const statusElement = document.querySelector<HTMLElement>('#status')!;
const detailElement = document.querySelector<HTMLElement>('#detail')!;
const pause = document.querySelector<HTMLInputElement>('#pause')!;

async function initialize(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const origin = tab?.url ? new URL(tab.url).origin : '';
  const status = await chrome.runtime.sendMessage({ type: 'status' }) as Status;
  statusElement.textContent = `Model: ${status.model} · Backend: ${status.backend}`;
  detailElement.textContent = `Inference: on-device${status.message ? ` · ${status.message}` : ''}`;
  if (!origin.startsWith('http')) { pause.disabled = true; return; }
  const state = await chrome.runtime.sendMessage({ type: 'site-state', origin });
  pause.checked = state.paused;
  pause.addEventListener('change', () => { void chrome.runtime.sendMessage({ type: 'pause', origin, paused: pause.checked }); });
}

void initialize().catch((error: unknown) => { statusElement.textContent = 'Status unavailable'; detailElement.textContent = error instanceof Error ? error.message : ''; });
