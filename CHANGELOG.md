# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-08

### Added

- Control of Lyngdorf MP-40, MP-50, MP-60 processors (and Steinway Lyngdorf P100, P200,
  P300), TDAI-1120 and TDAI-3400 amplifiers, and the TDAI-2170 through a serial-to-IP bridge,
  over the local network (TCP port 84).
- One device per zone (Zone B on the MP processors): power, volume in dB bounded by a maximum
  volume of your choice, mute, source; voicing, RoomPerfect position, audio mode (MP) and audio
  format on the main zone. The lists are read on the amplifier, again at each power on.
- Changes made with the remote show up at once (persistent connection, reconnection).
- Dashboard widget "Lyngdorf amplifier": volume, power, source, voicing, with power, volume
  and mute buttons, each block can be hidden.
- Scene actions "play a source" (turns on, selects by name, sets the volume) and "change the
  volume", scene trigger "connection lost or restored".
- "Test the connection" action. English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-lyngdorf/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-lyngdorf/releases/tag/v1.0.0
