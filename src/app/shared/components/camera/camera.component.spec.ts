import { ChangeDetectionStrategy, Component, NgModule } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SharedModule } from '../../shared.module';
import { CameraComponent } from './camera.component';

class FakeTrack {
  stop = vi.fn();
}

const stream = () => {
  const track = new FakeTrack();
  return { track, media: { getTracks: () => [track] } as unknown as MediaStream };
};

describe('CameraComponent', () => {
  let getUserMedia: ReturnType<typeof vi.fn>;
  let devices: { kind: string }[];
  const original = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

  function useCamera(media: unknown = {}) {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: media,
      configurable: true,
    });
  }

  beforeEach(() => {
    devices = [{ kind: 'videoinput' }];
    getUserMedia = vi.fn().mockImplementation(() => Promise.resolve(stream().media));
    useCamera({ getUserMedia, enumerateDevices: () => Promise.resolve(devices) });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (original) Object.defineProperty(navigator, 'mediaDevices', original);
    else delete (navigator as unknown as Record<string, unknown>)['mediaDevices'];
  });

  async function create(inputs: Partial<CameraComponent> = {}) {
    TestBed.configureTestingModule({ imports: [SharedModule] });
    const fixture = TestBed.createComponent(CameraComponent);
    Object.assign(fixture.componentInstance, inputs);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return {
      fixture,
      component: fixture.componentInstance,
      element: fixture.nativeElement as HTMLElement,
      button: () =>
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.btn-primary')!,
    };
  }

  /** A live camera whose picture is `width` x `height`; the frame the canvas makes is recorded. */
  function frames(width: number, height: number) {
    const sizes: number[][] = [];
    const draw = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: draw,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
      callback: BlobCallback,
      type?: string,
      quality?: unknown,
    ) {
      sizes.push([this.width, this.height]);
      callback(new Blob(['frame'], { type: type ?? 'image/png' }));
      void quality;
    });
    return { sizes, draw, size: { width, height } };
  }

  function sizeVideo(element: HTMLElement, width: number, height: number) {
    const video = element.querySelector('video')!;
    Object.defineProperty(video, 'videoWidth', { value: width, configurable: true });
    Object.defineProperty(video, 'videoHeight', { value: height, configurable: true });
  }

  it('asks for the front camera, picture only, and shows it live', async () => {
    const { component, element } = await create();

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    const request = getUserMedia.mock.calls[0][0];
    expect(request.audio).toBe(false);
    expect(request.video.facingMode).toBe('user');
    expect(component.state).toBe('live');
    expect(element.querySelector('video')!.srcObject).not.toBeNull();
  });

  it('says so when the browser has no camera support (an address without HTTPS, for example)', async () => {
    useCamera(undefined);

    const { component, element } = await create();

    expect(component.state).toBe('error');
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('HTTPS');
    expect(element.textContent).toContain('Try again');
  });

  it.each([
    ['NotAllowedError', 'blocked'],
    ['SecurityError', 'blocked'],
    ['NotFoundError', 'No camera was found'],
    ['NotFoundError', 'switched on'],
    ['NotReadableError', 'used by another app'],
    ['AbortError', 'could not be started'],
    ['AbortError', 'camera key or a sliding cover'],
  ])('explains a %s in plain words', async (name, words) => {
    getUserMedia.mockRejectedValue(Object.assign(new Error(name), { name }));

    const { component, element } = await create();

    expect(component.state).toBe('error');
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(words);
  });

  it('can try again after a problem', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    const { component, fixture, element } = await create();
    expect(component.state).toBe('error');

    element.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.state).toBe('live');
    expect(element.querySelector('[role="alert"]')).toBeNull();
  });

  it('cannot take a picture until the camera is live, or while busy or disabled', async () => {
    useCamera(undefined);
    const dead = await create();
    expect(dead.button().disabled).toBe(true);
    TestBed.resetTestingModule();

    useCamera({ getUserMedia, enumerateDevices: () => Promise.resolve(devices) });
    const live = await create();
    expect(live.button().disabled).toBe(false);
    live.component.busy = true;
    live.fixture.detectChanges();
    expect(live.button().disabled).toBe(true);
    live.component.busy = false;
    live.component.disabled = true;
    live.fixture.detectChanges();
    expect(live.button().disabled).toBe(true);
  });

  it('shows the label, and the busy label while the last picture is being checked', async () => {
    const { component, fixture, button } = await create({
      buttonLabel: 'Mark attendance',
      busyLabel: 'Checking...',
    });
    expect(button().textContent).toContain('Mark attendance');

    component.busy = true;
    fixture.detectChanges();

    expect(button().textContent).toContain('Checking...');
  });

  it('takes one frame as a JPEG when the button is pressed', async () => {
    const { fixture, component, element, button } = await create();
    const canvas = frames(640, 480);
    sizeVideo(element, 640, 480);
    const emitted: Blob[] = [];
    component.captured.subscribe((blob) => emitted.push(blob));

    button().click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(emitted.length).toBe(1);
    expect(emitted[0].type).toBe('image/jpeg');
    expect(canvas.sizes).toEqual([[640, 480]]);
    expect(canvas.draw).toHaveBeenCalledTimes(1);
  });

  it('scales a large picture down to 1280 pixels wide, keeping its shape', async () => {
    const { component, element } = await create();
    const canvas = frames(1920, 1080);
    sizeVideo(element, 1920, 1080);

    component.capture();

    expect(canvas.sizes).toEqual([[1280, 720]]);
  });

  it('does not take a picture while busy, disabled, or without a picture to take', async () => {
    const { component, element } = await create();
    const canvas = frames(640, 480);
    const emitted: Blob[] = [];
    component.captured.subscribe((blob) => emitted.push(blob));

    // the video has no size yet
    component.capture();
    sizeVideo(element, 640, 480);
    component.busy = true;
    component.capture();
    component.busy = false;
    component.disabled = true;
    component.capture();

    expect(emitted).toEqual([]);
    expect(canvas.sizes).toEqual([]);
  });

  it('mirrors the front camera like a mirror, but not the back one', async () => {
    const { component, fixture, element } = await create();
    const frame = () => element.querySelector('.frame')!;
    expect(frame().classList.contains('mirror')).toBe(true);

    component.switchCamera();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(frame().classList.contains('mirror')).toBe(false);

    component.mirror = false;
    component.switchCamera();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(frame().classList.contains('mirror')).toBe(false);
  });

  it('offers to switch cameras only when there are several, and switches', async () => {
    const single = await create();
    expect(single.element.textContent).not.toContain('Switch camera');
    TestBed.resetTestingModule();

    devices = [{ kind: 'videoinput' }, { kind: 'videoinput' }, { kind: 'audioinput' }];
    const { fixture, element } = await create();
    const first = getUserMedia.mock.calls.length;
    const button = [...element.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Switch camera'),
    )!;

    button.click();
    await fixture.whenStable();

    expect(getUserMedia.mock.calls.length).toBe(first + 1);
    expect(getUserMedia.mock.calls.at(-1)![0].video.facingMode).toBe('environment');
  });

  it('gives a frame on request, at the width and quality asked for', async () => {
    const { component, element } = await create();
    const asked: unknown[][] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
      callback: BlobCallback,
      type?: string,
      quality?: unknown,
    ) {
      asked.push([this.width, this.height, type, quality]);
      callback(new Blob(['frame'], { type }));
    });
    sizeVideo(element, 1280, 720);

    const frame = await component.grab(640, 0.85);

    expect(frame?.type).toBe('image/jpeg');
    expect(asked).toEqual([[640, 360, 'image/jpeg', 0.85]]);
  });

  it('gives no frame while the camera is not live', async () => {
    useCamera(undefined);
    const { component } = await create();

    expect(await component.grab()).toBeNull();
  });

  it('can leave out its button, for a parent that takes the frames itself', async () => {
    const { element } = await create({ showButton: false });

    expect(element.querySelector('.btn-primary')).toBeNull();
  });

  it('switches the camera off when it goes away', async () => {
    const live = stream();
    getUserMedia.mockResolvedValue(live.media);
    const { fixture } = await create();

    fixture.destroy();

    expect(live.track.stop).toHaveBeenCalled();
  });

  it('switches off the old camera before starting another', async () => {
    const first = stream();
    const second = stream();
    getUserMedia.mockResolvedValueOnce(first.media).mockResolvedValueOnce(second.media);
    const { component, fixture } = await create();

    component.switchCamera();
    await fixture.whenStable();

    expect(first.track.stop).toHaveBeenCalled();
    expect(second.track.stop).not.toHaveBeenCalled();
  });

  it('switches off a camera that was allowed after it was no longer wanted', async () => {
    const late = stream();
    let allow!: (media: MediaStream) => void;
    getUserMedia.mockReturnValueOnce(new Promise<MediaStream>((resolve) => (allow = resolve)));
    const { fixture } = await create();

    fixture.destroy();
    allow(late.media);
    await Promise.resolve();
    await Promise.resolve();

    expect(late.track.stop).toHaveBeenCalled();
  });
});

@Component({
  selector: 'app-camera-host',
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<app-camera><p class="guide">Fit your face in the oval</p></app-camera>`,
})
class CameraHostComponent {}

@NgModule({ declarations: [CameraHostComponent], imports: [SharedModule] })
class CameraHostModule {}

describe('CameraComponent drawing over the picture', () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

  afterEach(() => {
    vi.restoreAllMocks();
    if (original) Object.defineProperty(navigator, 'mediaDevices', original);
    else delete (navigator as unknown as Record<string, unknown>)['mediaDevices'];
  });

  async function host(media: unknown) {
    Object.defineProperty(navigator, 'mediaDevices', { value: media, configurable: true });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    TestBed.configureTestingModule({ imports: [CameraHostModule] });
    const fixture = TestBed.createComponent(CameraHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the guide over the live picture', async () => {
    const element = await host({
      getUserMedia: () => Promise.resolve({ getTracks: () => [] }),
      enumerateDevices: () => Promise.resolve([]),
    });

    expect(element.querySelector('.frame .guide')?.textContent).toContain('oval');
  });

  it('shows no guide while there is no picture', async () => {
    const element = await host(undefined);

    expect(element.querySelector('.guide')).toBeNull();
  });
});
