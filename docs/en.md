# Lyngdorf

Control a Lyngdorf processor or amplifier from Gladys, on your local network: power, volume,
mute, source, voicing, RoomPerfect position, and Zone B on the MP processors. The integration
keeps a connection open to the amplifier (TCP port 84, the control protocol documented by
Lyngdorf), so a change made with the remote shows up in Gladys at once.

> **Developed without the hardware: feedback welcome.** The integration follows the "External
> Control" manuals of each model and was tested against a simulated amplifier. If something
> behaves differently on yours, please say so on the Gladys forum or in a GitHub issue.

## What you get

| Model                                                    | Devices in Gladys |
| -------------------------------------------------------- | ----------------- |
| MP-40, MP-50, MP-60 (and Steinway Lyngdorf P100/200/300) | Main zone, Zone B |
| TDAI-1120, TDAI-3400                                     | Main zone         |
| TDAI-2170 (through a serial-to-IP bridge)                | Main zone         |

Each zone has:

- **Power** (on / standby);
- **Volume (dB)**, from -80 dB up to the maximum volume of the configuration;
- **Mute**;
- **Source**, the list read on the amplifier (the names you gave the inputs);
- main zone only: **Voicing**, **RoomPerfect position**, **Audio mode** (MP) and **Audio
  format** (what the amplifier is playing, MP and TDAI-1120/3400).

The lists are read again whenever the amplifier turns on: a source added or renamed appears
without anything to do (the device does not need an update).

## Configuration

1. On the amplifier, keep **network standby** (not deep sleep: in deep sleep the amplifier
   leaves the network and cannot be turned on remotely). Note its IP address (INFO button of the
   remote) and give it a fixed address in your router.
2. In Gladys, open the integration, enter the **IP address**, choose the **model** and the
   **maximum volume (dB)**: Gladys never sets a higher volume, and the volume slider stops there.
   The default is -10 dB.
3. The **TCP port** stays at 84, except for a TDAI-2170 behind a serial-to-IP bridge (the
   TDAI-2170 only has a serial port; set the bridge to 115200 baud, 8N1, raw TCP).
4. Choose the **language** of the feature names (set when a device is added).
5. Open **Discovery**, add the main zone (and Zone B if you use it).

## Actions

**Test the connection** checks that the amplifier answers and shows its model, its number of
sources and whether it is on.

## Scenes

Actions:

- **Lyngdorf: play a source**: turns the zone on if needed, waits until it is on, selects the
  source **by its name** (case does not matter), then sets the volume if you gave one. Outputs:
  the source and the volume, for the next actions of the scene.
- **Lyngdorf: change the volume**: raises or lowers the volume by a number of dB (e.g. -6 when
  the doorbell rings), within the maximum volume.

Trigger:

- **Lyngdorf: connection lost or restored**: the amplifier has been off the network for a
  minute (`lost`), or came back (`restored`). Deep sleep standby takes the amplifier off the
  network: that fires it too.

Power, volume, source and the other features can also be set and tested in scenes like any
Gladys device.

## Dashboard

The **Lyngdorf amplifier** widget shows a zone: the live volume, power, source, voicing and
RoomPerfect position, with four buttons: power, volume down, volume up (by a step of 1, 2, 3 or
5 dB) and mute. Each block can be hidden from the widget settings. The usual Gladys device
widget works too.

## Limits

- **In standby, the amplifier ignores almost every command** (measured on a P200: volume, mute,
  voicing...). Gladys therefore refuses them with a message, and only power on and the source
  (which wakes an MP up) are sent. Turn the zone on first, or use the "play a source" scene
  action.
- The volume of the amplifier may be capped lower by its own "maximum volume" setting.
- Volume changes are reported at most every 100 ms by the amplifier.
- One amplifier per integration.
- The TDAI-2170 needs a serial-to-IP bridge, and has no audio format.

## Troubleshooting

- **"No answer from the amplifier"**: check the IP address, that the amplifier is in network
  standby (not deep sleep) and that nothing blocks TCP port 84. If another app also controls the
  amplifier over the network, try closing it.
- **A command fails with "in standby"**: turn the zone on first.
- **A source is missing**: it may be hidden or disabled in the amplifier setup; the list is read
  again at the next power on.
- For more details, set `LOG_LEVEL=debug` on the integration: every line received is logged.
