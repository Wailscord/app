const still = (k: number | number[]) => ({ a: 0, k });
const at = (t: number, s: number[]) => ({ t, s, i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } });
const pulse = {
  v: "5.7.0", fr: 60, ip: 0, op: 90, w: 200, h: 200, nm: "Mock pulse", ddd: 0, assets: [],
  layers: [{
    ddd: 0, ind: 1, ty: 4, nm: "Ring", sr: 1, ao: 0, ip: 0, op: 90, st: 0, bm: 0,
    ks: { o: { a: 1, k: [at(0, [0]), at(20, [100]), at(90, [0])] }, r: still(0), p: still([100, 100, 0]), a: still([0, 0, 0]),
      s: { a: 1, k: [at(0, [20, 20, 100]), at(90, [150, 150, 100])] } },
    shapes: [{ ty: "gr", it: [
      { ty: "el", p: still([0, 0]), s: still([100, 100]) },
      { ty: "st", c: still([1, 0, 0, 1]), o: still(100), w: still(8), lc: 2, lj: 2 },
      { ty: "tr", p: still([0, 0]), a: still([0, 0]), s: still([100, 100]), r: still(0), o: still(100) },
    ] }],
  }],
};

export const animationChunk = `data:text/javascript,${encodeURIComponent(`JSON.parse('${JSON.stringify(pulse)}')`)}`;
