"use strict";

function loadSolution(files) {
  function locateFile(name) {
    if (!Object.hasOwn(files, name) || new URL(files[name], location.href).origin !== location.origin) {
      throw new Error("Unknown segmentation asset");
    }
    return files[name];
  }

  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false });
  if (!gl?.getContextAttributes()?.alpha) throw new Error("WebGL2 alpha unavailable");
  canvas.addEventListener("webglcontextlost", fail);
  self.window = self;
  self.document = Object.assign(new EventTarget(), {
    createElement(tag) {
      if (tag === "canvas") return canvas;
      if (tag !== "script") throw new Error("Unsupported segmentation resource");
      return Object.assign(new EventTarget(), {
        setAttribute(name, value) { if (name === "src") this.src = value; },
      });
    },
    body: {
      appendChild(script) {
        importScripts(script.src);
        script.dispatchEvent(new Event("load"));
      },
    },
  });
  importScripts(locateFile("selfie_segmentation.js"));
  const model = new self.SelfieSegmentation({ locateFile });
  model.setOptions({ modelSelection: 1, useCpuInference: true });
  return { model, gl };
}

function fail() {
  self.postMessage(null);
}

self.onmessageerror = self.onunhandledrejection = fail;
self.onmessage = ({ data: files }) => {
  const { model, gl } = loadSolution(files);
  let mask;
  model.onResults(({ image, segmentationMask }) => {
    image?.close();
    mask = segmentationMask;
  });
  self.onmessage = async ({ data: frame }) => {
    try {
      await model.send({ image: frame });
      if (gl.isContextLost() || !(mask instanceof ImageBitmap) || mask.width !== frame.width || mask.height !== frame.height) {
        return fail();
      }
      self.postMessage(mask, [mask]);
    } catch {
      fail();
    } finally {
      frame.close();
      mask?.close();
      mask = undefined;
    }
  };
};
