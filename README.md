# Transalpin VAN-Transport-Protocol

Static web page where club members register their containers for the Transalpin
van (Zürich → Hamburg and back). For each container it prints two A4 labels in
"ethernet frame" style (one for the way there, one for the way back) and a
payload list with the precise content, as needed for the Carnet ATA.

No build step, no server: everything runs in the browser. The only third-party
code is the bundled QR code generator in `vendor/`.
Containers are saved in the member's browser (local storage) and can be
exported to and imported from files. The only data that leaves the browser by
itself is the e-mail the member sends to `transalpin@hatinter.net`, with
themself in CC.

## Files

- `index.html` - form and explanations
- `config.js` - **edit this**: club and assembly suggestions, aggregation points, handling flags, event name, collector address
- `app.js` - container list, label and payload list rendering, validation, export/import, mail draft
- `style.css` - screen and print layout (A4 landscape)
- `vendor/qrcode.js` - [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 1.4.4 by Kazuhiko Arase, MIT license

## Publish on GitHub Pages

1. Push this folder to a GitHub repository.
2. Repository → Settings → Pages → "Deploy from a branch", branch `main`, folder `/ (root)`.

## Data format (VTP/2.1)

### Container ID and deduplication

Every container gets a random six-character ID (`[2-9A-HJ-NP-Z]{6}`) when it is
created. The ID never changes: not on edits, not on export and import. It is
printed on the labels and the payload list and is part of every mail.

**Collection rule: group the mails by container ID and keep the last one per
ID.** Two boxes of the same kind are two containers with two IDs, so both
survive. A resubmission or a handover to another person keeps the ID and
replaces the older sheet. If the last mail of an ID is a withdrawal
(`cancelled` is set), the container does not travel.

If one ID arrives with different contact names, somebody probably used a file
as a template for a different box: check by hand instead of dropping one.

### Export files and the block in the mail

Project files (`40c3_transalpin_<club>.project.json`), container files
(`40c3_transalpin_<club>_<container>.container.json`) and the block in the
mails all hold the same structure. A container file is a project file with
exactly one container.

```json
{
  "format": "transalpin-vtp-export",
  "version": 1,
  "kind": "container",
  "event": "40C3",
  "club": "Luxeria",
  "exportedAt": "2026-12-02T19:04:00.000Z",
  "containers": [
    {
      "sheet": {
        "id": "K7QF3M", "name": "Telefonkiste", "club": "Luxeria",
        "dstLocation": "Messe Hamburg", "dstHabitat": "Transalpin", "dstAssembly": "Luxeria",
        "srcAddr": "Bitwäscherei, Zürich",
        "weight": "18.5", "dimL": "60", "dimW": "40", "dimH": "30",
        "qos": "AF",
        "cName": "nick", "cDect": "", "cMatrix": "", "cPhone": "",
        "flags": ["FRAGILE"], "notes": "",
        "items": [[4, "Yealink T46G", 80]],
        "value": 320,
        "fcs": "0x1A2B3C4D"
      },
      "packed": true,
      "printed": "0x1A2B3C4D",
      "mailed": "",
      "cancelled": "",
      "everMailed": false
    }
  ]
}
```

- `club` is who the container belongs to, `dstAssembly` where it goes at the
  event. Usually the same, but not always.
- `items` is a list of `[quantity, description, CHF per piece]`; `value` is the
  total in CHF.
- `fcs` is a CRC32 (hex, upper case) over `JSON.stringify` of the sheet without
  the `fcs` field, keys in the order shown. It identifies one version of a
  container; the ID identifies the container.
- `printed` and `mailed` hold the FCS the container had when it was marked
  (empty = not done). `cancelled` holds the time of the withdrawal.
- `everMailed` stays true once a container was marked as mailed, also after
  unticking it for a correction. The page only lets such a container be deleted
  after it was marked as cancelled.

### Reading the mails

Every mail ends with a block like this:

```
-----BEGIN TRANSALPIN VTP/2.1-----
H4sIAAAAAAAAA41Uy27bMBD8FYJnO5DkR2Lf0qRAD0VRIO2p6IGWVhYbihRIyqkR+N+7pCRbctyi
...
-----END TRANSALPIN VTP/2.1-----
```

The marker lines carry the protocol version. Between them is the container
export from above as JSON, gzip-compressed and base64-encoded. To read it: take the text between the two marker lines, drop
every character that is not a base64 character (line breaks, `> ` quote marks),
decode, gunzip, parse. Browsers without gzip support send the JSON
uncompressed; check for the gzip signature (`1f 8b`) after decoding.

```sh
sed -n '/BEGIN TRANSALPIN VTP/,/END TRANSALPIN VTP/p' mail.txt \
  | grep -v TRANSALPIN | tr -cd 'A-Za-z0-9+/=' | base64 -d | gunzip
```

The page itself also imports a saved mail text: "Import" accepts project
files, container files and text files that contain such a block.

A withdrawal mail has `WITHDRAWN` in the subject and `cancelled` set in its
block.

### QR code

The QR code on each label holds the line `VTP2.1 ` followed by the sheet as
JSON, without `items` (long lists made the code unscannable) and with
`"itemCount": <count>` instead. Match it to the mailed sheet by `id` and `fcs`.
Non-ASCII characters are written as JSON `\uXXXX` escapes; any JSON parser
turns them back into umlauts.
