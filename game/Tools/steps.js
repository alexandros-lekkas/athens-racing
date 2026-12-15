// Build steps that can be sliced (performance round 4). A world module's
// build written as a generator (`function*`, with `yield` between pieces of
// work and `yield*` into sub-steps) runs in one go through drain() for
// callers that want it synchronously (tests, tools), and in ~8 ms slices
// on the loading page (Tools/play.js runSliced), so the spinner, input and
// the rest of the page keep the main thread between pieces.
export function drain(steps){
  for(;;){const r=steps.next();if(r.done)return r.value;}
}
