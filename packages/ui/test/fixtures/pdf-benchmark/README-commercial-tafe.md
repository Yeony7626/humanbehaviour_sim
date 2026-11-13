# Commercial Tafe PDF door regression

`commercial-tafe-source.json` contains compressed input vectors and text extracted
from the owner's supplied `commercial-sample-tafe.pdf`, page 1. Source and decoded
payload SHA-256 hashes are retained in the fixture. The PDF binary is not bundled.
Decode `payload.data` from base64, then inflate with zlib to obtain `{paths,texts}`.

Coordinates are PDF page points (612 × 792). Calibration uses the printed 10-foot
scale bar, measured at approximately 48 points: 3.048 / 48 metres per point.
The crop includes the floor and excludes sheet notes. These are development
regressions for this sample, not an independent accuracy benchmark or phase gate.

The owner identified two missing lower office doors and the common-area double
door. Hand-read room interior points and doorway locations live in
`pdf-commercial-doors.test.ts`; they are assertions, never detector inputs.
The tests check distinct offices and shared openings after label review, including
one full-width double opening. Shared boundaries may register to nearby wall axes
within the importer's existing 0.25 m tolerance. `AREA` is retained as a name,
without inferring a simulation programme. Floor access remains user-confirmed.
