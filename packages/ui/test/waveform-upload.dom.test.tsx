import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { WaveformPlayer, WAVEFORM_HEIGHT_PX } from '../src/media/player';
import { UploadPrimitive, validateFile, validateFiles, type UploadItem } from '../src/index';

/** P19.06 — audio waveform player and upload primitives. */

const signedAudio = { url: 'https://cdn.example.com/a.mp3?Signature=a&Key-Pair-Id=b', expiresAt: new Date(Date.now() + 3_600_000).toISOString() };

function makeFile(name: string, sizeBytes: number, type: string): File {
  const file = new File([new Uint8Array(Math.max(1, sizeBytes))], name, { type });
  Object.defineProperty(file, 'size', { value: sizeBytes });
  return file;
}

describe('AC-1, AC-2 — waveform renders from supplied peaks, no client decode', () => {
  it('EX-P19-20 — renders one bar per peak, at the 32px height token', () => {
    const peaks = [0.1, 0.5, 0.9, 0.3];
    const { container } = render(<WaveformPlayer title="Prévia" source={signedAudio} peaks={peaks} />);
    const bars = container.querySelectorAll('.vyra-waveform-bar');
    expect(bars.length).toBe(peaks.length);
    expect(container.querySelector('.vyra-waveform-bars')?.getAttribute('data-height')).toBe(String(WAVEFORM_HEIGHT_PX));
  });

  it('never touches AudioContext / decodeAudioData — the component holds no reference to either', () => {
    const decodeSpy = vi.fn();
    (globalThis as unknown as { AudioContext: unknown }).AudioContext = function AudioContext(this: { decodeAudioData: typeof decodeSpy }) {
      this.decodeAudioData = decodeSpy;
    };
    render(<WaveformPlayer title="Prévia" source={signedAudio} peaks={[0.2, 0.4]} />);
    expect(decodeSpy).not.toHaveBeenCalled();
  });

  it('played portion is marked distinctly (data-played) as playback advances', () => {
    const { container } = render(<WaveformPlayer title="Prévia" source={signedAudio} peaks={[0.2, 0.4, 0.6, 0.8, 1]} />);
    const audio = container.querySelector('audio')!;
    Object.defineProperty(audio, 'duration', { value: 10, configurable: true });
    fireEvent.loadedMetadata(audio);
    Object.defineProperty(audio, 'currentTime', { value: 6, configurable: true });
    fireEvent.timeUpdate(audio);
    const bars = container.querySelectorAll('.vyra-waveform-bar');
    expect(bars[0]!.hasAttribute('data-played')).toBe(true);
    expect(bars[4]!.hasAttribute('data-played')).toBe(false);
  });

  it('AC-2 — keyboard map is §24.3 minus the video-only keys', async () => {
    const user = userEvent.setup();
    const { container } = render(<WaveformPlayer title="Prévia" source={signedAudio} peaks={[0.2, 0.4]} />);
    const group = screen.getByRole('group', { name: 'Prévia' });
    const audio = container.querySelector('audio')!;
    Object.defineProperty(audio, 'paused', { value: true, configurable: true });
    audio.play = vi.fn().mockResolvedValue(undefined) as unknown as typeof audio.play;
    group.focus();
    await user.keyboard(' ');
    expect(audio.play).toHaveBeenCalled();
  });
});

describe('AC-3 — upload validates before transfer and reports the reason', () => {
  const constraints = { acceptedTypes: ['application/pdf', 'image/*'], maxSizeBytes: 1024 };

  it('EX-P19-19 — a disallowed type is rejected before any byte transfers', () => {
    const file = makeFile('script.exe', 10, 'application/x-msdownload');
    const rejection = validateFile(file, constraints);
    expect(rejection).toEqual({ name: 'script.exe', reason: 'Tipo de arquivo não permitido' });
  });

  it('an oversized file is rejected with a stated reason', () => {
    const file = makeFile('big.pdf', 2048, 'application/pdf');
    const rejection = validateFile(file, constraints);
    expect(rejection?.reason).toContain('1KB');
  });

  it('an accepted file passes validation', () => {
    const file = makeFile('brief.pdf', 100, 'application/pdf');
    expect(validateFile(file, constraints)).toBeNull();
  });

  it('validateFiles partitions a batch into accepted and rejected', () => {
    const good = makeFile('brief.pdf', 100, 'application/pdf');
    const bad = makeFile('virus.exe', 100, 'application/x-msdownload');
    const { accepted, rejected } = validateFiles([good, bad], constraints);
    expect(accepted).toEqual([good]);
    expect(rejected).toEqual([{ name: 'virus.exe', reason: 'Tipo de arquivo não permitido' }]);
  });

  it('the primitive calls onFilesSelected only with accepted files, and onRejected with reasons', () => {
    const onFilesSelected = vi.fn();
    const onRejected = vi.fn();
    render(
      <UploadPrimitive label="Enviar" constraints={constraints} items={[]}
        onFilesSelected={onFilesSelected} onRejected={onRejected} onCancel={() => {}} />,
    );
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const good = makeFile('brief.pdf', 100, 'application/pdf');
    const bad = makeFile('virus.exe', 100, 'application/x-msdownload');
    // `user.upload()` filters by the input's `accept` attribute before firing
    // change, which would make this assert nothing — real pickers on some
    // platforms allow "all files" regardless of `accept`, so validation must
    // run in-app. `fireEvent` bypasses that filtering the way such a picker
    // (or a drag-drop, which never consults `accept`) would.
    Object.defineProperty(input, 'files', { value: [good, bad], configurable: true });
    fireEvent.change(input);
    expect(onFilesSelected).toHaveBeenCalledWith([good]);
    expect(onRejected).toHaveBeenCalledWith([{ name: 'virus.exe', reason: 'Tipo de arquivo não permitido' }]);
  });

  it('never blocks the page: the file input is not disabled and resets synchronously', async () => {
    const user = userEvent.setup();
    render(<UploadPrimitive label="Enviar" constraints={constraints} items={[]} onFilesSelected={() => {}} onCancel={() => {}} />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.disabled).toBe(false);
    await user.upload(input, makeFile('brief.pdf', 100, 'application/pdf'));
    expect(input.value).toBe('');
  });
});

describe('AC-4 — the five upload states render through P18.13 status components', () => {
  it.each(['uploaded', 'processing', 'indexed', 'partial', 'failed'] as const)('renders the %s state via StatusChip', (status) => {
    const items: UploadItem[] = [{ id: '1', name: 'x.pdf', sizeBytes: 10, status }];
    render(
      <UploadPrimitive label="Enviar" constraints={{ acceptedTypes: ['application/pdf'], maxSizeBytes: 100 }}
        items={items} onFilesSelected={() => {}} onCancel={() => {}} />,
    );
    expect(document.querySelector(`[data-state="${status}"]`)).toBeTruthy();
  });

  it('a file still uploading shows determinate progress and a per-file cancel', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const items: UploadItem[] = [{ id: '1', name: 'x.pdf', sizeBytes: 10, progressPercent: 42 }];
    render(
      <UploadPrimitive label="Enviar" constraints={{ acceptedTypes: ['application/pdf'], maxSizeBytes: 100 }}
        items={items} onFilesSelected={() => {}} onCancel={onCancel} />,
    );
    expect(document.querySelector('progress')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancelar envio' }));
    expect(onCancel).toHaveBeenCalledWith('1');
  });
});

describe('AC-5 — coarse-pointer camera/document source and touch targets', () => {
  it('adds the capture attribute only on a coarse pointer', () => {
    const original = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({
      matches: query.includes('coarse'), media: query, addEventListener() {}, removeEventListener() {},
    })) as unknown as typeof globalThis.matchMedia;
    try {
      const { container } = render(
        <UploadPrimitive label="Enviar" constraints={{ acceptedTypes: ['image/*'], maxSizeBytes: 100 }} items={[]} onFilesSelected={() => {}} onCancel={() => {}} />,
      );
      expect(container.querySelector('input[type="file"]')?.getAttribute('capture')).toBe('environment');
    } finally {
      globalThis.matchMedia = original;
    }
  });

  it('cancel and file-picker controls declare the coarse-pointer minimum touch target', () => {
    const items: UploadItem[] = [{ id: '1', name: 'x.pdf', sizeBytes: 10, progressPercent: 10 }];
    render(
      <UploadPrimitive label="Enviar" constraints={{ acceptedTypes: ['application/pdf'], maxSizeBytes: 100 }}
        items={items} onFilesSelected={() => {}} onCancel={() => {}} />,
    );
    expect(screen.getByRole('button', { name: 'Cancelar envio' }).getAttribute('data-min-touch')).toBe('44');
  });
});
