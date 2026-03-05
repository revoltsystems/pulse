/*
 * Copyright (c) 2025 Xibo Signage Ltd
 *
 * Xibo - Digital Signage - https://xibosignage.com
 *
 * This file is part of Xibo.
 *
 * Xibo is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * any later version.
 *
 * Xibo is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with Xibo.  If not, see <http://www.gnu.org/licenses/>.
 */
import './assets/fonts.css';
import './assets/main.css';
import '@xibosignage/xibo-layout-renderer/dist/styles.css';

import $ from 'jquery';
import XiboLayoutRenderer, { ConsumerPlatform, IXlr, OptionsType } from '@xibosignage/xibo-layout-renderer';
import DefaultLayout from './layout/defaultLayout';

import { ConfigHandler } from './ConfigHandler';
import { ConfigData } from '@shared/types';
import logo from './assets/images/logo.png';

let xlr: IXlr;

if (window.__extendedConsole) {
  (globalThis as any).console = window.__extendedConsole;
}

console.alert('Loading renderer process . . .');

// Setup broadcast channel listeners
const bc = new BroadcastChannel('statsBC');

bc.addEventListener('message', (event) => {
  const eventData = event.data;
  console.debug('[Renderer::BroadcastChannel:statsBC] Received event', event);
  window.playerAPI.sendStatsBCMessage(eventData);
});

const runConfigHandler = async (config: ConfigData) => {
  const { callbackName } = await window.playerAPI.requestCallback();
  const mainCallback = async (...args) => {
    return await window.playerAPI.invokeCallback(callbackName, ...args);
  };

  // Show the configure view
  console.log('onConfigure: show configure view');
  const configHandler = new ConfigHandler(config, mainCallback);

  configHandler.init();

  // Run config
  await configHandler.run();
};

const getAdminElements = () => {
  return {
    overlay: document.getElementById('admin-overlay'),
    ipRow: document.getElementById('admin-ip-row'),
    ip: document.getElementById('admin-ip'),
    code: document.getElementById('admin-code'),
    expires: document.getElementById('admin-code-expiry'),
    input: document.getElementById('admin-code-input') as HTMLInputElement | null,
    message: document.getElementById('admin-message'),
    unlockButton: document.getElementById('admin-unlock-btn') as HTMLButtonElement | null,
    minimizeButton: document.getElementById('admin-minimize-btn') as HTMLButtonElement | null,
    lockButton: document.getElementById('admin-lock-btn') as HTMLButtonElement | null,
    closeButton: document.getElementById('admin-close-btn') as HTMLButtonElement | null,
  };
};
let isAdminIpVisible = false;

const setAdminMessage = (message: string) => {
  const el = getAdminElements().message;
  if (el) {
    el.textContent = message;
  }
};

const setOverlayVisible = (visible: boolean) => {
  const { overlay } = getAdminElements();
  if (overlay) {
    overlay.style.display = visible ? 'flex' : 'none';
  }
};

const refreshAdminInfo = async () => {
  const { ip, ipRow, code, expires, message } = getAdminElements();
  const info = await window.playerAPI.getAdminInfo();

  if (ip && isAdminIpVisible) {
    ip.textContent = info.ipAddresses.length > 0 ? info.ipAddresses.join(', ') : 'No IPv4 found';
  } else if (ip) {
    ip.textContent = 'Hidden (Alt+F3)';
  }

  if (ipRow) {
    ipRow.style.display = isAdminIpVisible ? 'flex' : 'none';
  }

  if (code) {
    code.textContent = info.unlockCode;
  }

  if (expires) {
    expires.textContent = new Date(info.unlockCodeExpiresAt).toLocaleTimeString();
  }

  if (message) {
    message.textContent = info.isAdminMode
      ? 'Admin mode is enabled. Fullscreen will stay off until you lock it.'
      : 'Enter code to unlock admin mode.';
  }
};

const initAdminOverlay = () => {
  const { input, unlockButton, minimizeButton, lockButton, closeButton, overlay } = getAdminElements();

  if (!overlay || !input || !unlockButton || !minimizeButton || !lockButton || !closeButton) {
    return;
  }

  window.playerAPI.onToggleAdminOverlay(async () => {
    const isVisible = overlay.style.display === 'flex';
    if (!isVisible) {
      await refreshAdminInfo();
      input.value = '';
      setOverlayVisible(true);
      input.focus();
      return;
    }
    setOverlayVisible(false);
  });

  window.playerAPI.onToggleAdminIp(async () => {
    isAdminIpVisible = !isAdminIpVisible;
    await refreshAdminInfo();
  });

  unlockButton.addEventListener('click', async () => {
    const code = input.value.trim();
    if (!code) {
      setAdminMessage('Enter unlock code.');
      return;
    }

    const response = await window.playerAPI.adminUnlock(code);
    if (!response.success) {
      setAdminMessage(response.message || 'Unlock failed.');
      await refreshAdminInfo();
      return;
    }

    setAdminMessage(response.message || 'Admin mode enabled.');
    await refreshAdminInfo();
  });

  minimizeButton.addEventListener('click', async () => {
    const response = await window.playerAPI.adminMinimize();
    setAdminMessage(response.message || 'Window minimized.');
  });

  lockButton.addEventListener('click', async () => {
    const response = await window.playerAPI.adminLock();
    setAdminMessage(response.message || 'Returned to fullscreen mode.');
    await refreshAdminInfo();
  });

  closeButton.addEventListener('click', () => {
    setOverlayVisible(false);
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && overlay.style.display === 'flex') {
      setOverlayVisible(false);
    }
  });
};

export const startApp = async () => {
  const config = await window.apiHandler.getConfig();

  const xlrOptions: Partial<OptionsType> = {
    appHost: 'http://localhost:9696/files/',
    platform: ConsumerPlatform.ELECTRON, // TODO: XLR should support "electron" as a type (as well as webOS, Tizen, etc)
    config: {
      cmsUrl: config.cmsUrl ?? window.location.origin,
      cmsKey: config.cmsKey ?? '',
      schemaVersion: config.xmdsVersion as number,
      hardwareKey: config.hardwareKey as string,
    },
    icons: {
      splashScreen: logo,
      logo: logo,
    },
  };

  // Create a splash screen
  const splash = new DefaultLayout();
  splash.path = '0.xlf';

  let layoutLoop = [splash];

  xlr = XiboLayoutRenderer(layoutLoop, [], xlrOptions as any);
  xlr.init().then((response: any) => {
    console.log('onConfigure: play schedules');
    console.log(response);
    xlr.playSchedules(response);
  });

  // Set global xlr for browser access
  window.xlr = xlr;
};

window.playerAPI.onConfigure(async (config: ConfigData) => {
  console.log('onConfigure');
  window.config = config;

  if (!config.cmsUrl) {
    runConfigHandler(config);
  } else {
    startApp();
  }
});

window.playerAPI.onStateChange((state) => {
  $('#status').html(state);
});

window.playerAPI.onUpdateLoop((layouts) => {
  console.debug('[window.playerAPI.onUpdateLoop]', { layouts });
  if (xlr) {
    console.debug('[window.playerAPI.onUpdateLoop] > Emitting updateLoop to XLR');
    xlr.emitter.emit('updateLoop', layouts);
  }
});

window.playerAPI.onUpdateUniqueLayouts(async layouts => {
  if (xlr) {
    console.debug('[Renderer::onUpdateUniqueLayouts]', { layouts });
    await xlr.updateScheduleLayouts(layouts);
  }
});

window.playerAPI.onShowStatusWindow((timeout) => {
  console.debug('[Renderer::onShowStatusWindow]', { timeout });
  $('#status').show();
  setTimeout(() => {
    $('#status').hide();
  }, timeout * 1000);
});

const init = async () => {
  initAdminOverlay();

  const config = await window.apiHandler.loadConfig();
  console.debug('[RENDERER] init > config', config);
  window.config = config;

  if (!config.isConfigured) {
    runConfigHandler(config);
  } else {
    const { callbackName } = await window.playerAPI.requestCallback();
    const mainCallback = async (...args) => {
      return await window.playerAPI.invokeCallback(callbackName, ...args);
    };

    // Run mainCallback
    await mainCallback({ context: 'renderer' });

    console.debug('[RENDERER] > startApp(): Called mainCallback');
    await startApp();
  }
};

init();
