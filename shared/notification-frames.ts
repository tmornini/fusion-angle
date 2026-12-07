// The notification stream's wire: `text/event-stream`
// frames, UTF-8, each one a conforming parser dispatches,
// so no data line is empty. A frame carries no `id:` line,
// so nothing resumes from one, and no `retry:` line.

export const EVENT_STREAM_TYPE = 'text/event-stream';

// The stream's first frame: the process hears the bell.
export const OPEN_FRAME = 'event: open\ndata: open\n\n';

// Something the stream hears for changed. It names nothing
// but itself: the reader reads again.
export const RING_FRAME = 'event: ring\ndata: ring\n\n';

// A comment line, which a parser dispatches to nobody: the
// write a silent stream is given.
export const HEARTBEAT_FRAME = ': heartbeat\n\n';
