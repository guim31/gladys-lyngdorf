# Lyngdorf for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration for **Lyngdorf**
processors and amplifiers, over the local network with the text control protocol documented by
Lyngdorf (TCP port 84):

- **MP-40, MP-50, MP-60** processors (and the Steinway Lyngdorf **P100, P200, P300**, same
  protocol): main zone and Zone B;
- **TDAI-1120, TDAI-3400** amplifiers;
- **TDAI-2170**, through a serial-to-IP bridge (its manual documents only a serial port).

> **Developed without the hardware: feedback welcome.** Everything follows the "External
> Control" manuals of each model, and was tested against a simulated amplifier written from
> them (`test/fixtures/fakeLyngdorf.js`), never against a real unit.

## What it does

- One Gladys device per zone: **power**, **volume in dB** (bounded by a maximum volume you
  choose), **mute**, **source** (the list read on the amplifier), and on the main zone
  **voicing**, **RoomPerfect position**, **audio mode** (MP) and **audio format** (read only).
- A persistent connection: changes made with the remote or the front panel are pushed to Gladys
  at once (feedback level 1, or `!SUBSCRIBE` on the TDAI-2170), with reconnection and a liveness
  check.
- A dashboard widget (volume, power, source, voicing, with power, volume and mute buttons), two
  scene actions (play a source by name, change the volume by a step) and a scene trigger
  (connection lost or restored).
- English, French, German and Spanish.

## Requirements

- Gladys Assistant 5.1.0 or later.
- The amplifier in **network standby** (in deep sleep it leaves the network), reachable from
  Gladys on TCP port 84, ideally with a fixed IP address.

## Installation

In Gladys: **Integrations → Install from GitHub**, then enter
`https://github.com/guim31/gladys-lyngdorf`. Open the integration, enter the IP address, the
model and the maximum volume, then add the zones from the **Discovery** tab. The user
documentation is in [`docs/`](docs/en.md) (also in French, German and Spanish).

## Limits

- In standby the amplifier silently discards almost every write (measured on a P200 by the
  authors of the `lyngdorf` Python library): Gladys refuses them with a message instead of
  showing a value that would not apply. Power and source selection still go through.
- One amplifier per integration.
- No streaming transport (play / pause / track) and no channel trims: the scope is the
  amplifier, not the network player.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
node test/fixtures/fakeLyngdorf.js --model mp --port 8484   # a fake amplifier to play with
```

See [`CLAUDE.md`](CLAUDE.md) for the architecture and the protocol notes.

## Credits

- Lyngdorf Audio, for publishing the "External Control" manuals of its products.
- The [`lyngdorf`](https://github.com/fishloa/lyngdorf) Python library (MIT), used by the Home
  Assistant integration: its copies of the manuals and its hardware measurements on a P200
  (standby behaviour, ceilings, power-on order) shaped this integration and its fake amplifier.
- The [Home Assistant Lyngdorf integration](https://www.home-assistant.io/integrations/lyngdorf)
  (Apache 2.0), for the idea.

This project is not affiliated with, endorsed by or sponsored by Lyngdorf Audio or Steinway
Lyngdorf. Lyngdorf, RoomPerfect and the product names are trademarks of their owners.

## License

[Apache 2.0](LICENSE)
