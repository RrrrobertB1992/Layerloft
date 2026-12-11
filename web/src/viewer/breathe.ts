/**
 * Lets the browser handle clicks, scrolling and drawing before the next step
 * of loading. Reading a model runs on the page itself, so without this the
 * page would be frozen until the whole model is ready.
 */
export function breathe(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}
