import type { MidiDeviceInfo, MidiMessageEvent } from '../types/music';

export type MidiStatus = 'idle' | 'requesting' | 'connected' | 'unsupported' | 'denied' | 'error';

type MessageListener = (msg: MidiMessageEvent) => void;
type DevicesListener = (devices: MidiDeviceInfo[], selectedId: string | null) => void;
type StatusListener = (status: MidiStatus, errorMessage?: string) => void;

class MidiEngine {
  private midiAccess: MIDIAccess | null = null;
  private connectPromise: Promise<void> | null = null;
  private selectedInputId: string | null = null;
  private selectedOutputId: string | null = null;
  private status: MidiStatus = 'idle';
  private errorMessage: string | undefined;

  private activeChannelsByNote = new Map<number, Set<number>>();
  private lastNoteOnAt = new Map<number, number>();
  private activeOutgoingNotes = new Set<number>();

  private messageListeners = new Set<MessageListener>();
  private devicesListeners = new Set<DevicesListener>();
  private outputsListeners = new Set<DevicesListener>();
  private statusListeners = new Set<StatusListener>();

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
  }

  getStatus(): { status: MidiStatus; errorMessage?: string } {
    return { status: this.status, errorMessage: this.errorMessage };
  }

  getDevices(): MidiDeviceInfo[] {
    if (!this.midiAccess) return [];
    const list: MidiDeviceInfo[] = [];
    this.midiAccess.inputs.forEach((input) => {
      const name = input.name || 'Unknown MIDI Device';
      const manufacturer = input.manufacturer || '';
      const combined = `${name} ${manufacturer}`.toLowerCase();
      list.push({
        id: input.id,
        name,
        manufacturer,
        state: input.state,
        isCasio: combined.includes('casio') || combined.includes('ct-s1') || combined.includes('cts1'),
      });
    });
    return list;
  }

  getOutputDevices(): MidiDeviceInfo[] {
    if (!this.midiAccess) return [];
    const list: MidiDeviceInfo[] = [];
    this.midiAccess.outputs.forEach((output) => {
      const name = output.name || 'Unknown MIDI Output';
      const manufacturer = output.manufacturer || '';
      const combined = `${name} ${manufacturer}`.toLowerCase();
      list.push({
        id: output.id,
        name,
        manufacturer,
        state: output.state,
        isCasio: combined.includes('casio') || combined.includes('ct-s1') || combined.includes('cts1'),
      });
    });
    return list;
  }

  getSelectedDeviceId(): string | null {
    return this.selectedInputId;
  }

  getSelectedOutputId(): string | null {
    return this.selectedOutputId;
  }

  hasConnectedOutput(): boolean {
    if (!this.midiAccess || !this.selectedOutputId) return false;
    const out = this.midiAccess.outputs.get(this.selectedOutputId);
    return Boolean(out && out.state === 'connected');
  }

  async connect(forceRescan = false): Promise<void> {
    if (!this.isSupported()) {
      this.setStatus(
        'unsupported',
        'Web MIDI API is not supported in this browser. Please open this app in Google Chrome, Microsoft Edge, or Opera.'
      );
      return;
    }

    if (this.midiAccess && !forceRescan) {
      this.setStatus('connected');
      this.refreshBindings();
      return;
    }

    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.setStatus('requesting');
    this.connectPromise = (async () => {
      try {
        const access = await navigator.requestMIDIAccess({ sysex: false });
        this.midiAccess = access;
        access.onstatechange = () => {
          this.refreshBindings();
        };
        this.setStatus('connected');
        this.refreshBindings();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'MIDI permission denied or unavailable.';
        if (msg.toLowerCase().includes('security') || msg.toLowerCase().includes('permission')) {
          this.setStatus('denied', 'MIDI access permission was denied. Allow MIDI devices in browser site settings.');
        } else {
          this.setStatus('error', msg);
        }
      } finally {
        this.connectPromise = null;
      }
    })();

    return this.connectPromise;
  }

  selectDevice(deviceId: string | null): void {
    this.selectedInputId = deviceId;
    this.activeChannelsByNote.clear();
    this.lastNoteOnAt.clear();
    this.bindInputs();
    this.notifyDevices();
  }

  selectOutputDevice(deviceId: string | null): void {
    this.sendAllNotesOff();
    this.selectedOutputId = deviceId;
    this.notifyOutputs();
  }

  sendNoteOn(note: number, velocity = 92, channel = 1): boolean {
    if (!this.midiAccess || !this.selectedOutputId) return false;
    const output = this.midiAccess.outputs.get(this.selectedOutputId);
    if (!output || output.state !== 'connected') return false;

    const ch = Math.max(0, Math.min(15, channel - 1));
    const n = Math.max(0, Math.min(127, Math.round(note)));
    const vel = Math.max(1, Math.min(127, Math.round(velocity)));

    output.send([0x90 | ch, n, vel]);
    this.activeOutgoingNotes.add(n);
    return true;
  }

  sendNoteOff(note: number, channel = 1): boolean {
    if (!this.midiAccess || !this.selectedOutputId) return false;
    const output = this.midiAccess.outputs.get(this.selectedOutputId);
    if (!output || output.state !== 'connected') return false;

    const ch = Math.max(0, Math.min(15, channel - 1));
    const n = Math.max(0, Math.min(127, Math.round(note)));

    output.send([0x80 | ch, n, 0]);
    this.activeOutgoingNotes.delete(n);
    return true;
  }

  sendSustain(down: boolean, channel = 1): boolean {
    if (!this.midiAccess || !this.selectedOutputId) return false;
    const output = this.midiAccess.outputs.get(this.selectedOutputId);
    if (!output || output.state !== 'connected') return false;

    const ch = Math.max(0, Math.min(15, channel - 1));
    output.send([0xb0 | ch, 64, down ? 127 : 0]);
    return true;
  }

  sendAllNotesOff(channel = 1): void {
    if (!this.midiAccess || !this.selectedOutputId) {
      this.activeOutgoingNotes.clear();
      return;
    }
    const output = this.midiAccess.outputs.get(this.selectedOutputId);
    if (output && output.state === 'connected') {
      const ch = Math.max(0, Math.min(15, channel - 1));
      output.send([0xb0 | ch, 64, 0]);
      this.activeOutgoingNotes.forEach((n) => {
        output.send([0x80 | ch, n, 0]);
      });
      // CC 123: All Notes Off safety message
      output.send([0xb0 | ch, 123, 0]);
    }
    this.activeOutgoingNotes.clear();
  }

  private refreshBindings(): void {
    const devices = this.getDevices();
    const stillPresent = devices.some((d) => d.id === this.selectedInputId && d.state === 'connected');
    if (!stillPresent) {
      const casio = devices.find((d) => d.isCasio && d.state === 'connected');
      const anyConnected = devices.find((d) => d.state === 'connected');
      this.selectedInputId = casio?.id ?? anyConnected?.id ?? null;
    }

    const outputs = this.getOutputDevices();
    const outStillPresent = outputs.some((d) => d.id === this.selectedOutputId && d.state === 'connected');
    if (!outStillPresent) {
      const casioOut = outputs.find((d) => d.isCasio && d.state === 'connected');
      const anyOut = outputs.find((d) => d.state === 'connected');
      this.selectedOutputId = casioOut?.id ?? anyOut?.id ?? null;
    }

    this.bindInputs();
    this.notifyDevices();
    this.notifyOutputs();
  }

  private bindInputs(): void {
    if (!this.midiAccess) return;
    this.midiAccess.inputs.forEach((input) => {
      if (input.id === this.selectedInputId) {
        input.onmidimessage = (event) => this.handleMidiMessage(event);
      } else {
        input.onmidimessage = null;
      }
    });
  }

  private handleMidiMessage(event: MIDIMessageEvent): void {
    const data = event.data;
    if (!data || data.length < 2) return;

    const statusByte = data[0];
    const command = statusByte & 0xf0;
    const channel = (statusByte & 0x0f) + 1;
    const data1 = data[1];
    const data2 = data.length > 2 ? data[2] : 0;

    if (command === 0x90 && data2 > 0) {
      const now = performance.now();
      let channels = this.activeChannelsByNote.get(data1);
      const wasActive = Boolean(channels && channels.size > 0);
      if (!channels) {
        channels = new Set<number>();
        this.activeChannelsByNote.set(data1, channels);
      }
      channels.add(channel);

      const lastAt = this.lastNoteOnAt.get(data1) ?? -Infinity;
      if (wasActive || now - lastAt < 50) {
        return;
      }

      this.lastNoteOnAt.set(data1, now);
      this.emitMessage({
        type: 'noteon',
        note: data1,
        velocity: data2,
        channel,
        timestamp: now,
      });
    } else if (command === 0x80 || (command === 0x90 && data2 === 0)) {
      const channels = this.activeChannelsByNote.get(data1);
      if (channels) {
        channels.delete(channel);
        if (channels.size > 0) {
          return;
        }
        this.activeChannelsByNote.delete(data1);
      }
      this.emitMessage({
        type: 'noteoff',
        note: data1,
        velocity: command === 0x80 ? data2 : 0,
        channel,
        timestamp: performance.now(),
      });
    } else if (command === 0xb0) {
      this.emitMessage({
        type: 'cc',
        ccNumber: data1,
        ccValue: data2,
        velocity: 0,
        channel,
        timestamp: performance.now(),
      });
    }
  }

  private setStatus(status: MidiStatus, errorMessage?: string): void {
    this.status = status;
    this.errorMessage = errorMessage;
    this.statusListeners.forEach((cb) => cb(status, errorMessage));
  }

  private emitMessage(msg: MidiMessageEvent): void {
    this.messageListeners.forEach((cb) => cb(msg));
  }

  private notifyDevices(): void {
    const devices = this.getDevices();
    this.devicesListeners.forEach((cb) => cb(devices, this.selectedInputId));
  }

  private notifyOutputs(): void {
    const outputs = this.getOutputDevices();
    this.outputsListeners.forEach((cb) => cb(outputs, this.selectedOutputId));
  }

  onMessage(listener: MessageListener): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onDevicesChange(listener: DevicesListener): () => void {
    this.devicesListeners.add(listener);
    listener(this.getDevices(), this.selectedInputId);
    return () => this.devicesListeners.delete(listener);
  }

  onOutputsChange(listener: DevicesListener): () => void {
    this.outputsListeners.add(listener);
    listener(this.getOutputDevices(), this.selectedOutputId);
    return () => this.outputsListeners.delete(listener);
  }

  onStatusChange(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status, this.errorMessage);
    return () => this.statusListeners.delete(listener);
  }
}

export const midiEngine = new MidiEngine();
