import type { Object3D } from 'three';
import { useEffect, useRef, useState } from 'react';
import type { ViewableFormat } from '../viewer/formats';
import { breathe } from '../viewer/breathe';
import { loadModelObject } from '../viewer/loadModel';
import { buildPlate } from '../viewer/plate';
import { createViewerScene, type ViewerScene } from '../viewer/scene';
import { loadSlicerColorsOn, saveSlicerColorsOn } from '../viewer/settings';
import { hasSlicerObject, showSlicerColors } from '../viewer/slicerMesh';

export interface ViewerSource {
  name: string;
  url: string;
  format: ViewableFormat;
}

type ViewerState = { kind: 'loading' } | { kind: 'ready' } | { kind: 'error'; message: string };

/**
 * The 3D preview of one model file, or of several pieces together on a plate. It is loaded on demand (see ModelPage), so
 * three.js is only downloaded when a preview is opened.
 */
export default function ModelViewer({
  sources,
  label,
}: {
  sources: ViewerSource[];
  label: string;
}) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ViewerScene | null>(null);
  const sourcesKey = sources.map((source) => source.url).join('\n');
  const [state, setState] = useState<ViewerState>({ kind: 'loading' });
  // The object that is shown, and whether it has the colors of a slicer file.
  const shownRef = useRef<Object3D | null>(null);
  const [hasColors, setHasColors] = useState(false);
  const [colorsOn, setColorsOn] = useState(loadSlicerColorsOn);

  useEffect(() => {
    const container = canvasRef.current;
    if (container === null) {
      return undefined;
    }
    const controller = new AbortController();
    setState({ kind: 'loading' });
    setHasColors(false);

    const loading = Promise.all(
      sources.map((source) =>
        loadModelObject(source.url, source.format, controller.signal).catch((error: unknown) => {
          const message = error instanceof Error ? error.message : 'The preview couldn’t be shown.';
          throw new Error(sources.length > 1 ? `${source.name}: ${message}` : message, {
            cause: error,
          });
        }),
      ),
    );

    loading
      .then(async (objects) => {
        await breathe();
        if (controller.signal.aborted) {
          return;
        }
        try {
          const shown = sources.length > 1 ? buildPlate(objects) : (objects[0] as Object3D);
          showSlicerColors(shown, loadSlicerColorsOn());
          shownRef.current = shown;
          sceneRef.current = createViewerScene(container, shown);
          setHasColors(hasSlicerObject(shown));
          setState({ kind: 'ready' });
        } catch {
          setState({ kind: 'error', message: 'This browser can’t show 3D previews.' });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState({
            kind: 'error',
            message: error instanceof Error ? error.message : 'The preview couldn’t be shown.',
          });
        }
      });

    return () => {
      controller.abort();
      sceneRef.current?.dispose();
      sceneRef.current = null;
      shownRef.current = null;
    };
    // `sources` is rebuilt on every render; the page remounts this for each choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourcesKey]);

  return (
    <div className="viewer">
      <div className="viewer-bar">
        <span className="viewer-label">Viewing {label}</span>
        <span className="viewer-actions">
          {hasColors && (
            <button
              type="button"
              aria-pressed={colorsOn}
              onClick={() => {
                const next = !colorsOn;
                setColorsOn(next);
                saveSlicerColorsOn(next);
                if (shownRef.current !== null) {
                  showSlicerColors(shownRef.current, next);
                }
                sceneRef.current?.redraw();
              }}
            >
              Colors
            </button>
          )}
          <button
            type="button"
            disabled={state.kind !== 'ready'}
            onClick={() => sceneRef.current?.reset()}
          >
            Reset view
          </button>
        </span>
      </div>
      <div className="viewer-stage">
        <div
          ref={canvasRef}
          className="viewer-canvas"
          tabIndex={0}
          role="group"
          aria-label={`3D preview of ${label}`}
        />
        {state.kind === 'loading' && (
          <p className="viewer-overlay" role="status">
            Loading the preview…
          </p>
        )}
        {state.kind === 'error' && (
          <p className="viewer-overlay viewer-error" role="alert">
            {state.message}
          </p>
        )}
      </div>
      <p className="viewer-help">Drag to turn, scroll to zoom, right-drag to pan.</p>
    </div>
  );
}
