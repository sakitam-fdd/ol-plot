/** Keep mouse compatibility while giving pen and touch one captured pointer. */
export function touchDrag(
  element: HTMLElement,
  start: (e: PointerEvent) => void,
  move: (e: PointerEvent) => void,
  end: () => void,
) {
  let id: number | undefined;
  element.style.touchAction = 'none';
  element.onpointerdown = (e) => {
    if (e.pointerType === 'mouse' || !e.isPrimary || id !== undefined) return;
    e.preventDefault();
    e.stopPropagation();
    element.setPointerCapture(e.pointerId);
    id = e.pointerId;
    start(e);
  };
  element.onpointermove = (e) => {
    if (id !== e.pointerId) return;
    e.stopPropagation();
    move(e);
  };
  const finish = (e: PointerEvent) => {
    if (id !== e.pointerId) return;
    id = undefined;
    end();
  };
  element.onlostpointercapture = finish;
  element.onpointercancel = finish;
  element.onpointerup = finish;
}
