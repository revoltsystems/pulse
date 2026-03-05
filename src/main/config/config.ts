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
const fs = require('fs/promises');
import { dirname, join } from 'path';
import { machineId } from 'node-machine-id';
import { RegisterDisplay } from '../xmds/response/registerDisplay';
import { State } from '../common/state';
import { randomUUID } from 'crypto';

export class Config {
  static resolveProfileName(argv: string[] = process.argv): string | null {
    const byEquals = argv.find((arg) => arg.startsWith('--profile='));
    const nextArgIndex = argv.findIndex((arg) => arg === '--profile');

    let profileCandidate = '';
    if (byEquals) {
      profileCandidate = byEquals.slice('--profile='.length);
    } else if (nextArgIndex >= 0 && argv[nextArgIndex + 1]) {
      profileCandidate = argv[nextArgIndex + 1];
    } else if (process.env.XIBO_PROFILE) {
      profileCandidate = process.env.XIBO_PROFILE;
    }

    const sanitized = (profileCandidate || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    return sanitized.length > 0 ? sanitized : null;
  }

  // Environment
  readonly platform: string;
  readonly appType: string = 'electron';

  // App information
  readonly version: string = "v4 R401";
  readonly versionCode: number = 401;

  // Config file
  readonly savePath: string;
  readonly cmsSavePath: string;
  readonly dbPath: string;
  readonly profileName: string | null;

  // State
  state: State;

  // Main configuration
  hardwareKey: string | undefined;
  xmrChannel: string | undefined;
  cmsUrl: string | undefined;
  cmsKey: string | undefined;
  library: string;

  // Settings from the CMS
  xmdsVersion: number | undefined;
  displayName: string | undefined;
  settings: any;

  constructor(app: Electron.App, platform: string, state: State) {
    const userDataPath = app.getPath('userData');
    this.profileName = Config.resolveProfileName();
    const savePath = this.profileName
      ? join(userDataPath, 'profiles', this.profileName)
      : userDataPath;

    this.savePath = join(savePath, 'config.json');
    this.cmsSavePath = join(savePath, 'cms_config.json');
    this.platform = platform;
    this.library = this.profileName
      ? join(app.getPath('documents'), 'xibo_library', this.profileName)
      : join(app.getPath('documents'), 'xibo_library');
    this.dbPath = join(savePath, 'playerDb.db');
    this.settings = {};
    this.state = state;
    this.state.appVersionCode = process.env.APP_VERSION_CODE || this.versionCode;
  };

  async load() {
    await fs.mkdir(dirname(this.savePath), { recursive: true });
    await fs.mkdir(this.library, { recursive: true });

    console.log(`Loading ${this.savePath}`);

    try {
      let data = await fs.readFile(this.savePath);
      data = JSON.parse(data);
      this.hardwareKey = data.hardwareKey ?? (await machineId()).substring(0, 40);
      this.cmsUrl = data.cmsUrl;
      this.cmsKey = data.cmsKey;
      this.xmrChannel = data.xmrChannel ?? randomUUID();
    } catch {
      // Probably the file doesn't exist.
      this.hardwareKey = (await machineId()).substring(0, 40);
      this.xmrChannel = randomUUID();
      await this.save();
    }

    console.log(`Loading ${this.cmsSavePath}`);

    try {
      let data = await fs.readFile(this.cmsSavePath);
      data = JSON.parse(data);
      this.displayName = data.displayName;
      this.xmdsVersion = data.xmdsVersion;
      this.settings = data.settings || {};
    } catch {
      // Probably the file doesn't exist.
      this.displayName = this.platform + ' Unknown player';
      await this.saveCms();
    }
  };

  async save() {
    console.log(`Saving ${this.savePath}`);
    await fs.mkdir(dirname(this.savePath), { recursive: true });
    await fs.writeFile(
      this.savePath,
      JSON.stringify({
        hardwareKey: this.hardwareKey,
        xmrChannel: this.xmrChannel,
        cmsUrl: this.cmsUrl,
        cmsKey: this.cmsKey,
      }, null, 2),
    );
  };

  async saveCms() {
    console.log(`Saving ${this.cmsSavePath}`);
    await fs.mkdir(dirname(this.cmsSavePath), { recursive: true });
    await fs.writeFile(
      this.cmsSavePath,
      JSON.stringify({
        displayName: this.displayName,
        xmdsVersion: this.xmdsVersion,
        settings: this.settings,
      }, null, 2),
    );
  };

  isConfigured() {
    const isCmsUrlSet = this.cmsUrl !== undefined && this.cmsUrl !== null && this.cmsUrl.trim() !== '';
    const isCmsKeySet = this.cmsKey !== undefined && this.cmsKey !== null && this.cmsKey.trim() !== '';

    return isCmsUrlSet && isCmsKeySet;
  }

  isLicensed() {
    return true;
    // return this.licence.licensed;
  }

  async setConfig(registerDisplay: RegisterDisplay) {
    console.log(`Set config from register display`);
    this.settings['licenceCode'] = registerDisplay.getSetting('licenceCode', null);
    this.settings['collectionInterval'] = registerDisplay.getSetting('collectInterval', 300);
    this.settings['xmrWebSocketAddress'] = registerDisplay.getSetting('xmrWebSocketAddress', null);
    this.settings['xmrCmsKey'] = registerDisplay.getSetting('xmrCmsKey', null);
    this.settings['isSspEnabled'] = registerDisplay.getSetting('isAdspaceEnabled', 0) === '1';
    this.settings['logLevel'] = registerDisplay.getSetting('logLevel', 'error');
    this.settings['aggregationLevel'] = registerDisplay.getSetting('aggregationLevel', 'Individual');
    this.settings['statsEnabled'] = registerDisplay.getSetting('statsEnabled', false) === '1';
    this.state.displayStatus = registerDisplay.status || 0;

    this.saveCms();
  }

  getSetting(setting: string, defaultValue?: any) {
    if (setting == 'library') {
      return this.library;
    }
    if (this.settings && this.settings[setting]) {
      return this.settings[setting];
    } else {
      return defaultValue || null;
    }
  }

  getXmdsPlayerType(): string {
    // Temporary until we get a suitable display profile into the CMS
    return 'linux'
    // We have a different display profile for electron on windows vs electron on linux.
    //return this.platform == 'win32' ? 'electron-win' : 'electron-linux';
  }

  toJson(): string {
    return JSON.stringify({
      platform: this.platform,
      appType: this.appType,
      version: this.version,
      versionCode: this.versionCode,
      savePath: this.savePath,
      cmsSavePath: this.cmsSavePath,
      dbPath: this.dbPath,
      hardwareKey: this.hardwareKey,
      xmrChannel: this.xmrChannel,
      profileName: this.profileName,
      cmsUrl: this.cmsUrl,
      cmsKey: this.cmsKey,
      library: this.library,
      xmdsVersion: this.xmdsVersion,
      displayName: this.displayName,
      settings: this.settings,
      isConfigured: this.isConfigured(),
      state: this.state.toJson(),
    });
  }
}
