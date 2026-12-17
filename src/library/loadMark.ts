/** Set on a screw's metadata when its recorded loads were worked out by Size fasteners, so a
 * later change to the design can show them out of date. A load typed in by hand carries no
 * mark and is never called out of date. */
export const LOADS_FROM = 'loadsFrom';
export const LOADS_FROM_SIZING = 'fastener-sizing';
/** Set with it: the library item of the screw the loads were worked out for. Another screw in its place
 * (a change of size) leaves the recorded loads out of date. */
export const LOADS_SCREW = 'loadsScrew';
