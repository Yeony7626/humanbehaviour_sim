// Run warnings in plain words (P6 visual review round 5, R5-FIX9).
/** The run warnings in one line (R5-FIX9): "Model notes: 290 brief jams, 1 person had no route"; the raw list behind
 *  "details". */
export function warningsLine(ws: readonly string[]): string {
  const n = (re: RegExp) => ws.filter((w) => re.test(w)).length;
  const jams = n(/^W_GRIDLOCK/), route = n(/^W_NO_ROUTE/), events = n(/^W_EVENT_/), desk = n(/^W_NO_DESK/), rest = ws.length - jams - route - events - desk;
  const parts = [jams ? `${jams} brief jam${jams === 1 ? '' : 's'}` : '', route ? `${route} ${route === 1 ? 'person' : 'people'} had no route` : '', events ? `${events} meeting attendance note${events === 1 ? '' : 's'}` : '', desk ? `${desk} ${desk === 1 ? 'person' : 'people'} without a free desk` : '', rest ? `${rest} other note${rest === 1 ? '' : 's'}` : ''].filter(Boolean);
  return `Model notes: ${parts.join(', ')}`;
}
