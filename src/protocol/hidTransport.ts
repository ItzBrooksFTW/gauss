import {
  AkkoV509Transport,
  CONFIG_USAGE,
  CONFIG_USAGE_PAGE,
  TELEMETRY_REPORT_ID,
  TELEMETRY_USAGE,
} from './akkoV509';
import {
  createHelperHidLink,
  createTauriHidLink,
  isHelperConnected,
  isTauriDesktop,
  listNativeHidDevices,
  probeHelper,
  type HidConnectOptions,
  type HidLink,
} from './desktopHid';
import { buildRongyuanPacket, parseUsbVersionResponse } from './rongyuan/packets';
import {
  MOD007_PROVEN_DEV_ID,
  RONGYUAN_BLE_FILTERS,
  findCatalogSummaryByDevId,
  getActiveHidFilters,
  getAllowedDevIds,
  getExperimentalRongyuanEnabled,
  isBleVidPid,
  isDongleVidPid,
  resolveRongyuanProfileByDevId,
  type HidVidPidFilter,
} from './rongyuan/registry';
import type { BoardFormFactor, BoardPhysicalStandard } from './rongyuan/types';
import { RongyuanConfigTransport } from './rongyuan/transport';
import {
  BluetoothHidLink,
  DongleHidLink,
  probeDongleLink,
} from './rongyuan/wirelessLink';
import { Yc3121ConfigTransport } from './rongyuan/yc3121Transport';
import type { BatteryStatus, ConnectionType, KeyboardTransport } from './types';

const BLE_USAGE_PAGE_1 = 0xff55;
const BLE_USAGE_PAGE_2 = 0xff66;
const BLE_USAGE = 0x0202;

function isBleWebHidDevice(d: HIDDevice): boolean {
  return d.collections.some(
    (c) =>
      (c.usagePage === BLE_USAGE_PAGE_1 || c.usagePage === BLE_USAGE_PAGE_2) &&
      c.usage === BLE_USAGE
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface WebHidConnectOptions extends HidConnectOptions {
  webHidDevice?: HIDDevice;
}

export interface RecognizedDevice {
  id: string;
  devId: number;
  vid: number;
  pid: number;
  company: string;
  displayName: string;
  physicalLayout: BoardPhysicalStandard;
  formFactor: BoardFormFactor;
  hasKnob?: boolean;
  hasScreen?: boolean;
  tier: 'proven' | 'staged' | 'experimental';
  transportLabel: string;
  connectionType?: ConnectionType;
  battery?: number | null;
  hasTelemetry: boolean;
  path?: string;
  webDevice?: HIDDevice;
}
/**
 * Configurable WebHID link supporting multiple Akko/Rongyuan VID/PID filters,
 * strictly targeting the vendor config interface (usagePage 0xFFFF, usage 0x02)
 * and pairing the telemetry interface (usagePage 0xFFFF, usage 0x01) on the same VID/PID.
 */
export function createConfigurableWebHidLink(
  defaultFilters: HidVidPidFilter[]
): HidLink {
  let configDev: HIDDevice | null = null;
  let telemetryDev: HIDDevice | null = null;
  let boundInputHandler: ((ev: HIDInputReportEvent) => void) | null = null;
  let boundConfigInputHandler: ((ev: HIDInputReportEvent) => void) | null = null;
  let reportHandler: (bytes: Uint8Array) => void = () => {};
  let rawInputHandler: ((reportId: number, bytes: Uint8Array) => void) | null = null;
  let detectedConnectionType: ConnectionType = 'usb';

  const attachTelemetry = async (tel: HIDDevice): Promise<boolean> => {
    try {
      if (!tel.opened) await tel.open();
      if (telemetryDev && boundInputHandler) {
        telemetryDev.removeEventListener('inputreport', boundInputHandler);
      }
      telemetryDev = tel;
      boundInputHandler = (ev: HIDInputReportEvent) => {
        if (ev.reportId !== TELEMETRY_REPORT_ID) return;
        const bytes = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
        reportHandler(bytes);
      };
      tel.addEventListener('inputreport', boundInputHandler);
      return true;
    } catch {
      telemetryDev = null;
      return false;
    }
  };

  return {
    get isOpen() {
      return configDev !== null && configDev.opened;
    },
    get productName() {
      return configDev?.productName ?? '';
    },
    get hasTelemetry() {
      return telemetryDev !== null && telemetryDev.opened;
    },
    get vid() {
      return configDev?.vendorId;
    },
    get pid() {
      return configDev?.productId;
    },
    get connectionType() {
      return detectedConnectionType;
    },

    setReportHandler(onReport5) {
      reportHandler = onReport5;
    },

    setRawInputHandler(onInput) {
      rawInputHandler = onInput;
    },

    async open(onReport5, opts?: WebHidConnectOptions) {
      if (!('hid' in navigator)) {
        throw new Error('WebHID is not supported in this browser. Use Chrome, Edge, or Opera.');
      }

      reportHandler = onReport5;
      const activeFilters =
        opts?.filters && opts.filters.length > 0 ? opts.filters : defaultFilters;

      let granted: HIDDevice[];
      if (opts?.webHidDevice) {
        granted = [opts.webHidDevice];
      } else {
        // Request vendor config interface (0xFFFF:0x02), telemetry (0xFFFF:0x01), and Bluetooth vendor interfaces
        const webFilters: HIDDeviceFilter[] = [];
        for (const f of activeFilters) {
          if (isBleVidPid(f.vid, f.pid)) continue;
          webFilters.push(
            { vendorId: f.vid, productId: f.pid, usagePage: CONFIG_USAGE_PAGE, usage: CONFIG_USAGE },
            { vendorId: f.vid, productId: f.pid, usagePage: CONFIG_USAGE_PAGE, usage: TELEMETRY_USAGE }
          );
        }
        for (const b of RONGYUAN_BLE_FILTERS) {
          webFilters.push({
            vendorId: b.vid,
            productId: b.pid,
            usagePage: b.usagePage,
            usage: b.usage,
          });
        }

        granted = await navigator.hid.requestDevice({ filters: webFilters });
        if (granted.length === 0) {
          throw new Error('No keyboard selected.');
        }
      }

      const allDevices = await navigator.hid.getDevices();
      const allowedSet = new Set(activeFilters.map((f) => `${f.vid}:${f.pid}`));
      const combined = [...new Set([...granted, ...allDevices])].filter((d) =>
        allowedSet.has(`${d.vendorId}:${d.productId}`)
      );

      // Prefer a config device matching what the user just picked in the WebHID picker
      const picked = granted[0];
      const sameModel = combined.filter(
        (d) => d.vendorId === picked.vendorId && d.productId === picked.productId
      );
      const searchPool = sameModel.length > 0 ? sameModel : combined;

      const cfg =
        searchPool.find((d) =>
          d.collections.some((c) => c.usagePage === CONFIG_USAGE_PAGE && c.usage === CONFIG_USAGE)
        ) ?? searchPool.find((d) => isBleWebHidDevice(d));
      if (!cfg) {
        throw new Error(
          'Could not find the Vendor Config interface (UsagePage 0xFFFF/0x02 or Bluetooth vendor interface). Make sure the keyboard is connected/awake and any official vendor software (such as Akko Cloud Driver) is completely closed.'
        );
      }

      const isBle = isBleWebHidDevice(cfg);
      detectedConnectionType = isBle
        ? 'bt'
        : isDongleVidPid(cfg.vendorId, cfg.productId)
          ? '24g'
          : 'usb';

      const tel =
        detectedConnectionType === 'usb'
          ? searchPool.find(
              (d) =>
                d.vendorId === cfg.vendorId &&
                d.productId === cfg.productId &&
                d.collections.some(
                  (c) => c.usagePage === CONFIG_USAGE_PAGE && c.usage === TELEMETRY_USAGE
                )
            )
          : undefined;

      if (!cfg.opened) await cfg.open();
      configDev = cfg;

      if (isBle) {
        if (boundConfigInputHandler) {
          cfg.removeEventListener('inputreport', boundConfigInputHandler);
        }
        boundConfigInputHandler = (ev: HIDInputReportEvent) => {
          const bytes = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
          rawInputHandler?.(ev.reportId, bytes);
        };
        cfg.addEventListener('inputreport', boundConfigInputHandler);
      } else if (tel) {
        await attachTelemetry(tel);
      }
    },

    async ensureTelemetry(onReport5) {
      reportHandler = onReport5;
      if (detectedConnectionType !== 'usb') return;
      if (telemetryDev?.opened || !('hid' in navigator) || !configDev) return;
      try {
        const granted = await navigator.hid.requestDevice({
          filters: [
            {
              vendorId: configDev.vendorId,
              productId: configDev.productId,
              usagePage: CONFIG_USAGE_PAGE,
              usage: TELEMETRY_USAGE,
            },
          ],
        });
        const tel = granted.find((d) =>
          d.collections.some(
            (c) => c.usagePage === CONFIG_USAGE_PAGE && c.usage === TELEMETRY_USAGE
          )
        );
        if (tel) await attachTelemetry(tel);
      } catch {
        // user dismissed picker
      }
    },

    async sendFeatureReport(reportId, data) {
      if (!configDev?.opened) throw new Error('Keyboard not connected');
      await configDev.sendFeatureReport(reportId, data);
    },

    async receiveFeatureReport(reportId) {
      if (!configDev?.opened) throw new Error('Keyboard not connected');
      const dv = await configDev.receiveFeatureReport(reportId);
      return new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
    },

    async sendOutputReport(reportId, data) {
      if (!configDev?.opened) throw new Error('Keyboard not connected');
      const col = configDev.collections.find((c) => c.outputReports && c.outputReports.length > 0);
      const outReport = col?.outputReports?.[0];
      const effectiveReportId = outReport?.reportId ?? reportId;
      let reportBytes = 0;
      if (outReport?.items) {
        let totalBits = 0;
        for (const item of outReport.items) {
          totalBits += (item.reportSize ?? 0) * (item.reportCount ?? 0);
        }
        reportBytes = Math.ceil(totalBits / 8);
      }
      let payload: Uint8Array<ArrayBuffer> = data;
      if (reportBytes > 0 && data.length !== reportBytes) {
        const sized = new Uint8Array(new ArrayBuffer(reportBytes));
        sized.set(data.subarray(0, Math.min(data.length, reportBytes)));
        payload = sized;
      }
      await configDev.sendReport(effectiveReportId, payload);
    },

    async close() {
      if (configDev && boundConfigInputHandler) {
        configDev.removeEventListener('inputreport', boundConfigInputHandler);
        boundConfigInputHandler = null;
      }
      if (telemetryDev && boundInputHandler) {
        telemetryDev.removeEventListener('inputreport', boundInputHandler);
        boundInputHandler = null;
      }
      try {
        if (configDev?.opened) await configDev.close();
      } catch {
        // ignore
      }
      try {
        if (telemetryDev?.opened) await telemetryDev.close();
      } catch {
        // ignore
      }
      configDev = null;
      telemetryDev = null;
    },
  };
}

/** Probe GET_USB_VERSION (0x8F) over an open HidLink to read firmware dev_id (uint32 LE) */
async function probeDeviceId(link: HidLink): Promise<number> {
  if (typeof link.devId === 'number' && link.devId > 0) {
    return link.devId;
  }
  const pkt = buildRongyuanPacket(0x8f, []);
  if (link.transactFeatureReport) {
    const res = await link.transactFeatureReport(0, pkt, 12, 0x8f);
    const parsed = parseUsbVersionResponse(res);
    if (parsed.valid && parsed.devId > 0) return parsed.devId;
  } else {
    for (let attempt = 1; attempt <= 4; attempt++) {
      await link.sendFeatureReport(0, pkt);
      await sleep(attempt === 1 ? 20 : 35);
      const res = await link.receiveFeatureReport(0);
      const parsed = parseUsbVersionResponse(res);
      if (parsed.valid && parsed.devId > 0) return parsed.devId;
      await sleep(30);
    }
  }
  throw new Error(
    'Keyboard did not respond to GET_USB_VERSION (0x8F). Make sure the keyboard is connected/awake and no other keyboard driver is open.'
  );
}

function mapDevIdToRecognizedDevice(
  params: {
    id: string;
    devId: number;
    vid: number;
    pid: number;
    productName: string;
    transportLabel: string;
    connectionType?: ConnectionType;
    battery?: number | null;
    hasTelemetry: boolean;
    path?: string;
    webDevice?: HIDDevice;
  },
  allowedSet: Set<number>
): RecognizedDevice | null {
  if (!allowedSet.has(params.devId)) return null;

  if (params.devId === MOD007_PROVEN_DEV_ID) {
    return {
      id: params.id,
      devId: params.devId,
      vid: params.vid,
      pid: params.pid,
      company: 'Akko',
      displayName: 'MOD007S V3 HE / YOTD V2',
      physicalLayout: 'iso',
      formFactor: '75%',
      hasKnob: true,
      hasScreen: false,
      tier: 'proven',
      transportLabel: params.transportLabel,
      connectionType: params.connectionType,
      battery: params.battery,
      hasTelemetry: params.hasTelemetry,
      path: params.path,
      webDevice: params.webDevice,
    };
  }

  const summary = findCatalogSummaryByDevId(params.devId);
  if (!summary) return null;

  const brand = summary.company
    ? summary.company.charAt(0).toUpperCase() + summary.company.slice(1)
    : 'Akko';

  return {
    id: params.id,
    devId: params.devId,
    vid: params.vid,
    pid: params.pid,
    company: brand,
    displayName: summary.displayName || params.productName || `Device ${params.devId}`,
    physicalLayout: summary.physicalLayout,
    formFactor: summary.formFactor,
    hasKnob: summary.hasKnob,
    hasScreen: summary.hasScreen,
    tier: summary.tier,
    transportLabel: params.transportLabel,
    connectionType: params.connectionType,
    battery: params.battery,
    hasTelemetry: params.hasTelemetry,
    path: params.path,
    webDevice: params.webDevice,
  };
}

/**
 * Enumerate currently plugged-in & recognized keyboards across Desktop, Gauss Helper,
 * or already-granted WebHID devices.
 */
export async function listRecognizedDevices(
  opts?: AutoConnectOptions
): Promise<RecognizedDevice[]> {
  const includeExperimental =
    opts?.includeExperimental ?? getExperimentalRongyuanEnabled();
  const filters = getActiveHidFilters(includeExperimental);
  const allowedSet = new Set(getAllowedDevIds(includeExperimental));

  if (isTauriDesktop() || isHelperConnected()) {
    const backendTag = isTauriDesktop() ? 'Native' : 'Helper';
    const raw = await listNativeHidDevices({ filters });
    const out: RecognizedDevice[] = [];
    for (const d of raw) {
      const conn: ConnectionType = d.connectionType ?? (isDongleVidPid(d.vid, d.pid) ? '24g' : 'usb');
      const connLabel = conn === '24g' ? '2.4 GHz' : conn === 'bt' ? 'Bluetooth' : 'USB';
      const mapped = mapDevIdToRecognizedDevice(
        {
          id: d.path,
          devId: d.devId,
          vid: d.vid,
          pid: d.pid,
          productName: d.productName,
          transportLabel: `${connLabel} · ${backendTag}`,
          connectionType: conn,
          battery: d.battery ?? null,
          hasTelemetry: d.hasTelemetry,
          path: d.path,
        },
        allowedSet
      );
      if (mapped) out.push(mapped);
    }
    return out;
  }

  if (typeof navigator === 'undefined' || !('hid' in navigator)) {
    return [];
  }

  try {
    const allDevices = await navigator.hid.getDevices();
    const filterSet = new Set(filters.map((f) => `${f.vid}:${f.pid}`));
    const cfgDevices = allDevices.filter(
      (d) =>
        filterSet.has(`${d.vendorId}:${d.productId}`) &&
        (d.collections.some(
          (c) => c.usagePage === CONFIG_USAGE_PAGE && c.usage === CONFIG_USAGE
        ) ||
          isBleWebHidDevice(d))
    );

    const out: RecognizedDevice[] = [];
    const pkt = buildRongyuanPacket(0x8f, []);

    for (let idx = 0; idx < cfgDevices.length; idx++) {
      const dev = cfgDevices[idx];
      const wasOpened = dev.opened;
      const isBle = isBleWebHidDevice(dev);
      const isDongle = !isBle && isDongleVidPid(dev.vendorId, dev.productId);
      const conn: ConnectionType = isBle ? 'bt' : isDongle ? '24g' : 'usb';
      const connLabel = conn === '24g' ? '2.4 GHz' : conn === 'bt' ? 'Bluetooth' : 'USB';
      let devId = 0;
      let battery: BatteryStatus | null = null;

      if (isBle || isDongle) {
        const rawLink = createConfigurableWebHidLink(filters);
        let wrappedLink: HidLink | null = null;
        try {
          await rawLink.open(() => {}, { webHidDevice: dev } as WebHidConnectOptions);
          if (isBle) {
            const btLink = new BluetoothHidLink(rawLink);
            await btLink.open(() => {});
            wrappedLink = btLink;
            const res = await btLink.transactFeatureReport(0, pkt, 40, 0x8f);
            const parsed = parseUsbVersionResponse(res);
            if (parsed.valid && parsed.devId > 0) devId = parsed.devId;
            battery = await btLink.refreshBattery().catch(() => null);
          } else {
            const probe = await probeDongleLink(rawLink);
            if (probe.isDongle) {
              const dongleLink = new DongleHidLink(rawLink, {
                legacyFbMode: probe.legacyFbMode,
                initialBattery: probe.status,
              });
              await dongleLink.open(() => {});
              wrappedLink = dongleLink;
              const res = await dongleLink.transactFeatureReport(0, pkt, 15, 0x8f);
              const parsed = parseUsbVersionResponse(res);
              if (parsed.valid && parsed.devId > 0) devId = parsed.devId;
              battery = await dongleLink.refreshBattery().catch(() => probe.status);
            } else {
              for (let attempt = 1; attempt <= 2; attempt++) {
                await rawLink.sendFeatureReport(0, pkt);
                await sleep(attempt === 1 ? 18 : 30);
                const res = await rawLink.receiveFeatureReport(0);
                const parsed = parseUsbVersionResponse(res);
                if (parsed.valid && parsed.devId > 0) {
                  devId = parsed.devId;
                  break;
                }
              }
            }
          }
        } catch {
          // wireless device may be asleep, busy, or disconnected
        } finally {
          if (wrappedLink) {
            if (!wasOpened) {
              await wrappedLink.close().catch(() => {});
            } else if (wrappedLink instanceof DongleHidLink || wrappedLink instanceof BluetoothHidLink) {
              wrappedLink.stopPolling();
            }
          } else if (!wasOpened) {
            await rawLink.close().catch(() => {});
          }
        }
      } else {
        try {
          if (!wasOpened) await dev.open();
          for (let attempt = 1; attempt <= 2; attempt++) {
            await dev.sendFeatureReport(0, pkt);
            await sleep(attempt === 1 ? 18 : 30);
            const dv = await dev.receiveFeatureReport(0);
            const parsed = parseUsbVersionResponse(
              new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength)
            );
            if (parsed.valid && parsed.devId > 0) {
              devId = parsed.devId;
              break;
            }
          }
        } catch {
          // device may be busy or disconnected
        } finally {
          if (!wasOpened && dev.opened) {
            await dev.close().catch(() => {});
          }
        }
      }

      if (devId > 0) {
        const hasTelemetry =
          conn === 'usb' &&
          allDevices.some(
            (t) =>
              t.vendorId === dev.vendorId &&
              t.productId === dev.productId &&
              t.collections.some(
                (c) => c.usagePage === CONFIG_USAGE_PAGE && c.usage === TELEMETRY_USAGE
              )
          );
        const mapped = mapDevIdToRecognizedDevice(
          {
            id: `webhid-${dev.vendorId}-${dev.productId}-${devId}-${idx}`,
            devId,
            vid: dev.vendorId,
            pid: dev.productId,
            productName: dev.productName ?? '',
            transportLabel: `${connLabel} · WebHID`,
            connectionType: conn,
            battery: battery?.level ?? null,
            hasTelemetry,
            webDevice: dev,
          },
          allowedSet
        );
        if (mapped) out.push(mapped);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export interface AutoConnectOptions {
  includeExperimental?: boolean;
  targetPath?: string;
  webHidDevice?: HIDDevice;
}

/**
 * Open a USB-wired Akko/Rongyuan keyboard via Tauri Desktop, Gauss Helper, or WebHID,
 * probe GET_USB_VERSION (0x8F) for firmware dev_id, and route strictly by dev_id to either:
 * - AkkoV509Transport (proven MOD007S V3 HE / YOTD V2, dev_id 2704)
 * - RongyuanConfigTransport (staged 5087V5 HE dev_id 3900, or opt-in experimental Akko/MonsGeek ry5088 HE)
 */
export async function connectKeyboardAuto(
  opts?: AutoConnectOptions
): Promise<KeyboardTransport> {
  const includeExperimental =
    opts?.includeExperimental ?? getExperimentalRongyuanEnabled();
  const filters = getActiveHidFilters(includeExperimental);
  const allowedDevIds = getAllowedDevIds(includeExperimental);
  const openOpts: WebHidConnectOptions = {
    filters,
    allowedDevIds,
    targetPath: opts?.targetPath,
    webHidDevice: opts?.webHidDevice,
  };

  let link: HidLink;
  if (isTauriDesktop()) {
    link = createTauriHidLink(TELEMETRY_REPORT_ID, openOpts);
  } else {
    const useHelper = isHelperConnected() || (await probeHelper(250));
    link = useHelper
      ? createHelperHidLink(TELEMETRY_REPORT_ID, openOpts)
      : createConfigurableWebHidLink(filters);
  }

  await link.open(() => {}, openOpts);

  // Wrap wireless links (2.4 GHz dongle or Bluetooth) with protocol framing + battery polling
  const linkConn: ConnectionType =
    link.connectionType ??
    (isBleVidPid(link.vid, link.pid)
      ? 'bt'
      : isDongleVidPid(link.vid, link.pid)
        ? '24g'
        : 'usb');

  if (linkConn === 'bt') {
    const initialBattery: BatteryStatus | null =
      typeof link.initialBattery === 'number'
        ? {
            level: link.initialBattery,
            online: true,
            connectionType: 'bt',
            updatedAt: Date.now(),
          }
        : null;
    const btLink = new BluetoothHidLink(link, { initialBattery });
    await btLink.refreshBattery().catch(() => {});
    btLink.startPolling();
    link = btLink;
  } else if (linkConn === '24g') {
    const probe = await probeDongleLink(link);
    if (probe.isDongle && probe.status && !probe.status.online) {
      await link.close().catch(() => {});
      throw new Error(
        '2.4 GHz wireless receiver detected, but the paired keyboard is asleep. Press any key on your keyboard to wake it and try again.'
      );
    }
    const initialBattery: BatteryStatus | null =
      probe.status ??
      (typeof link.initialBattery === 'number'
        ? {
            level: link.initialBattery,
            online: true,
            connectionType: '24g',
            updatedAt: Date.now(),
          }
        : null);
    const dongleLink = new DongleHidLink(link, {
      legacyFbMode: probe.legacyFbMode,
      initialBattery,
    });
    dongleLink.startPolling();
    link = dongleLink;
  }

  let devId: number;
  try {
    devId = await probeDeviceId(link);
  } catch (err) {
    await link.close().catch(() => {});
    throw err;
  }

  // Proven fast-path: Akko MOD007S V3 HE / YOTD V2 (dev_id 2704)
  if (devId === MOD007_PROVEN_DEV_ID) {
    return new AkkoV509Transport(link);
  }

  // Modular Rongyuan config-only transport matched strictly by dev_id
  const profile = await resolveRongyuanProfileByDevId(devId, includeExperimental);
  if (profile) {
    if (profile.capabilities.yc500) {
      return new Yc3121ConfigTransport(profile, link);
    }
    return new RongyuanConfigTransport(profile, link);
  }

  // Not matched — close cleanly and give a clear diagnostic message
  const vidHex =
    link.vid !== undefined ? `0x${link.vid.toString(16).toUpperCase().padStart(4, '0')}` : '????';
  const pidHex =
    link.pid !== undefined ? `0x${link.pid.toString(16).toUpperCase().padStart(4, '0')}` : '????';
  await link.close().catch(() => {});

  const knownSummary = findCatalogSummaryByDevId(devId);
  if (knownSummary && knownSummary.tier === 'experimental' && !includeExperimental) {
    const brand =
      knownSummary.company.charAt(0).toUpperCase() + knownSummary.company.slice(1);
    throw new Error(
      `Detected ${brand} ${knownSummary.displayName} (dev_id ${devId}, ${vidHex}:${pidHex}). This board is in the Experimental HE catalog — enable "Experimental HE Boards" below and try connecting again.`
    );
  }

  throw new Error(
    `Unsupported keyboard detected (VID ${vidHex}, PID ${pidHex}, dev_id ${devId}). Gauss matches strictly by firmware dev_id to prevent accidental misconfiguration.`
  );
}
