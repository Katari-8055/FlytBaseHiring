/** The control API: the same buttons as the control panel. */
import { call } from '../truth/api';

export const faults = {
  inject: (kind: string, options: { deviceId?: string; seconds?: number; value?: number } = {}) =>
    call('POST', '/api/control/fault', { kind, ...options }),
  clear: () => call('DELETE', '/api/control/fault'),
  sim: (action: 'start' | 'stop' | 'reset') => call('POST', '/api/control/sim', { action }),
  command: (deviceId: string, type: 'takeoff' | 'land') => call('POST', '/api/control/command', { deviceId, type }),
  video: (action: 'start' | 'stop', deviceId?: string) => call('POST', '/api/control/video', { action, deviceId }),
  addDrone: () => call('POST', '/api/control/drones', {}),
  removeDrone: (deviceId: string) => call('DELETE', `/api/control/drones/${deviceId}`),
};
