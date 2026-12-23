import { expect, test } from "vitest";
import { identity, indicator, pan, wheelZoom, zoomAt } from "./streamTransform";

test("wheel zoom preserves the point under the cursor after panning", () => {
  const view = pan(2, -.3, .15);
  const enlarged = wheelZoom(view, -250, .4, -.1);
  expect(enlarged.scale).toBeCloseTo(2.2);
  expect((.4 - enlarged.x) / enlarged.scale).toBeCloseTo((.4 - view.x) / 2);
  expect((-.1 - enlarged.y) / enlarged.scale).toBeCloseTo((-.1 - view.y) / 2);
  const back = wheelZoom(enlarged, 100, .4, -.1);
  expect(back.scale).toBeCloseTo(2);
  expect(back.x).toBeCloseTo(view.x);
  expect(back.y).toBeCloseTo(view.y);
});

test("dragging beyond opposite corners keeps the indicator within the minimap at every window size", () => {
  expect(indicator(pan(4, -10, 10))).toEqual({ left: "75%", top: "0%", width: "25%", height: "25%" });
  const large = zoomAt(identity, 10, .5, -.5);
  expect(large).toEqual({ scale: 5, x: -2, y: 2 });
  const small = zoomAt(large, 2, -.5, .5);
  expect(indicator(small)).toEqual({ left: "50%", top: "0%", width: "50%", height: "50%" });
  expect(zoomAt(small, .25, .3, -.2)).toEqual(identity);
});
