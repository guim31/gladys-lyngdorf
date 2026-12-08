// -----------------------------------------------------------------------------
// Every text the container produces, in the four languages of the Gladys
// interface (German says "du", Spanish "usted"). An entry is a string or a
// function of its arguments, per language.
// -----------------------------------------------------------------------------

import { LANGUAGES } from './config.js';

/** Gladys shows what a handler throws in red, what it resolves in green. */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

/** One language of an entry. */
export function t(entry, language, ...args) {
  const value = entry[language] ?? entry.en;
  return typeof value === 'function' ? value(...args) : value;
}

/** The four languages of an entry: `{ en, fr, de, es }`. */
export const localized = (entry, ...args) =>
  Object.fromEntries(LANGUAGES.map((language) => [language, t(entry, language, ...args)]));

/** Feature names (frozen at creation in Gladys: the `language` of the config). */
export const NAMES = Object.freeze({
  en: {
    power: 'Power',
    volume: 'Volume (dB)',
    mute: 'Mute',
    source: 'Source',
    voicing: 'Voicing',
    roomperfect: 'RoomPerfect position',
    audiomode: 'Audio mode',
    format: 'Audio format',
  },
  fr: {
    power: 'Marche',
    volume: 'Volume (dB)',
    mute: 'Sourdine',
    source: 'Source',
    voicing: 'Voicing',
    roomperfect: 'Position RoomPerfect',
    audiomode: 'Mode audio',
    format: 'Format audio',
  },
  de: {
    power: 'Ein/Aus',
    volume: 'Lautstärke (dB)',
    mute: 'Stummschaltung',
    source: 'Quelle',
    voicing: 'Voicing',
    roomperfect: 'RoomPerfect-Position',
    audiomode: 'Audiomodus',
    format: 'Audioformat',
  },
  es: {
    power: 'Encendido',
    volume: 'Volumen (dB)',
    mute: 'Silencio',
    source: 'Fuente',
    voicing: 'Voicing',
    roomperfect: 'Posición RoomPerfect',
    audiomode: 'Modo de audio',
    format: 'Formato de audio',
  },
});

/** The second zone, as Lyngdorf names it in the MP menus. */
export const ZONE2_NAME = Object.freeze({ en: 'Zone B', fr: 'Zone B', de: 'Zone B', es: 'Zona B' });

/** Status of the integration (Configuration screen). */
export const STATUS = Object.freeze({
  noHost: {
    en: 'Enter the IP address of the amplifier in the configuration.',
    fr: "Indiquez l'adresse IP de l'amplificateur dans la configuration.",
    de: 'Gib die IP-Adresse des Verstärkers in der Konfiguration ein.',
    es: 'Indique la dirección IP del amplificador en la configuración.',
  },
  unreachable: {
    en: (host, port) =>
      `No answer from the amplifier at ${host}:${port}. Is it on the network (network standby, not deep sleep)?`,
    fr: (host, port) =>
      `Pas de réponse de l'amplificateur à ${host}:${port}. Est-il sur le réseau (veille réseau, pas veille profonde) ?`,
    de: (host, port) =>
      `Keine Antwort vom Verstärker unter ${host}:${port}. Ist er im Netzwerk (Netzwerk-Standby, kein Tiefschlaf)?`,
    es: (host, port) =>
      `Sin respuesta del amplificador en ${host}:${port}. ¿Está en la red (reposo de red, no reposo profundo)?`,
  },
});

/** Errors of the commands, actions and scene actions. */
export const ERRORS = Object.freeze({
  unreachable: {
    en: 'The amplifier is not connected.',
    fr: "L'amplificateur n'est pas connecté.",
    de: 'Der Verstärker ist nicht verbunden.',
    es: 'El amplificador no está conectado.',
  },
  standby: {
    en: 'The amplifier is in standby: turn it on first.',
    fr: "L'amplificateur est en veille : allumez-le d'abord.",
    de: 'Der Verstärker ist im Standby: schalte ihn zuerst ein.',
    es: 'El amplificador está en reposo: enciéndalo primero.',
  },
  no_zone: {
    en: 'This model has no Zone B.',
    fr: "Ce modèle n'a pas de zone B.",
    de: 'Dieses Modell hat keine Zone B.',
    es: 'Este modelo no tiene zona B.',
  },
  no_list: {
    en: 'This model has no such setting.',
    fr: "Ce modèle n'a pas ce réglage.",
    de: 'Dieses Modell hat diese Einstellung nicht.',
    es: 'Este modelo no tiene este ajuste.',
  },
  unknown_option: {
    en: 'This choice is not on the amplifier (any more).',
    fr: "Ce choix n'existe pas (plus) sur l'amplificateur.",
    de: 'Diese Auswahl gibt es auf dem Verstärker (nicht mehr).',
    es: 'Esta opción no existe (ya) en el amplificador.',
  },
  unknown_volume: {
    en: 'The current volume is not known yet.',
    fr: "Le volume actuel n'est pas encore connu.",
    de: 'Die aktuelle Lautstärke ist noch nicht bekannt.',
    es: 'El volumen actual aún no se conoce.',
  },
  invalid: {
    en: 'Invalid value.',
    fr: 'Valeur invalide.',
    de: 'Ungültiger Wert.',
    es: 'Valor no válido.',
  },
  unknown_device: {
    en: 'Choose a Lyngdorf device of this integration.',
    fr: 'Choisissez un appareil Lyngdorf de cette intégration.',
    de: 'Wähle ein Lyngdorf-Gerät dieser Integration.',
    es: 'Elija un dispositivo Lyngdorf de esta integración.',
  },
  no_host: STATUS.noHost,
  unknown_source: {
    en: (name, names) => `No source "${name}" on the amplifier. Sources: ${names}.`,
    fr: (name, names) => `Pas de source « ${name} » sur l'amplificateur. Sources : ${names}.`,
    de: (name, names) => `Keine Quelle „${name}“ auf dem Verstärker. Quellen: ${names}.`,
    es: (name, names) => `No hay ninguna fuente «${name}» en el amplificador. Fuentes: ${names}.`,
  },
  no_power_on: {
    en: 'The amplifier did not turn on in time.',
    fr: "L'amplificateur ne s'est pas allumé à temps.",
    de: 'Der Verstärker hat sich nicht rechtzeitig eingeschaltet.',
    es: 'El amplificador no se encendió a tiempo.',
  },
});

/** Messages of the "Test the connection" action. */
export const CHECK = Object.freeze({
  ok: {
    en: (model, host, sources, on) =>
      `Connected to ${model} at ${host}: ${sources} source(s), ${on ? 'on' : 'in standby'}.`,
    fr: (model, host, sources, on) =>
      `Connecté à ${model} (${host}) : ${sources} source(s), ${on ? 'allumé' : 'en veille'}.`,
    de: (model, host, sources, on) =>
      `Verbunden mit ${model} (${host}): ${sources} Quelle(n), ${on ? 'eingeschaltet' : 'im Standby'}.`,
    es: (model, host, sources, on) =>
      `Conectado a ${model} (${host}): ${sources} fuente(s), ${on ? 'encendido' : 'en reposo'}.`,
  },
});

/** Texts of the dashboard widget (short: tiles, rows and buttons). */
export const WIDGET_TEXT = Object.freeze({
  volume: { en: 'Volume', fr: 'Volume', de: 'Lautstärke', es: 'Volumen' },
  power: { en: 'Power', fr: 'Marche', de: 'Ein/Aus', es: 'Encendido' },
  on: { en: 'On', fr: 'Allumé', de: 'Ein', es: 'Encendido' },
  standby: { en: 'Standby', fr: 'Veille', de: 'Standby', es: 'Reposo' },
  unreachable: { en: 'Unreachable', fr: 'Injoignable', de: 'Nicht erreichbar', es: 'Inaccesible' },
  source: { en: 'Source', fr: 'Source', de: 'Quelle', es: 'Fuente' },
  voicing: { en: 'Voicing', fr: 'Voicing', de: 'Voicing', es: 'Voicing' },
  roomperfect: { en: 'RoomPerfect', fr: 'RoomPerfect', de: 'RoomPerfect', es: 'RoomPerfect' },
  mute: { en: 'Mute', fr: 'Sourdine', de: 'Stumm', es: 'Silencio' },
  muted: { en: 'Muted', fr: 'Coupé', de: 'Stumm', es: 'Silenciado' },
  unmute: { en: 'Unmute', fr: 'Rétablir le son', de: 'Ton an', es: 'Activar sonido' },
  turnOn: { en: 'Turn on', fr: 'Allumer', de: 'Einschalten', es: 'Encender' },
  turnOff: { en: 'Standby', fr: 'Mettre en veille', de: 'Standby', es: 'Poner en reposo' },
  down: {
    en: (step) => `−${step} dB`,
    fr: (step) => `−${step} dB`,
    de: (step) => `−${step} dB`,
    es: (step) => `−${step} dB`,
  },
  up: {
    en: (step) => `+${step} dB`,
    fr: (step) => `+${step} dB`,
    de: (step) => `+${step} dB`,
    es: (step) => `+${step} dB`,
  },
  unknown: { en: '—', fr: '—', de: '—', es: '—' },
});

/** Toasts of the widget buttons. */
export const TOAST = Object.freeze({
  poweringOn: {
    en: 'Turning on…',
    fr: 'Allumage…',
    de: 'Wird eingeschaltet…',
    es: 'Encendiendo…',
  },
  poweringOff: {
    en: 'Going to standby…',
    fr: 'Mise en veille…',
    de: 'Wechsel in den Standby…',
    es: 'Pasando a reposo…',
  },
  volume: {
    en: (db) => `Volume ${db} dB`,
    fr: (db) => `Volume ${db} dB`,
    de: (db) => `Lautstärke ${db} dB`,
    es: (db) => `Volumen ${db} dB`,
  },
  muted: { en: 'Muted', fr: 'Son coupé', de: 'Stumm geschaltet', es: 'Silenciado' },
  unmuted: { en: 'Sound on', fr: 'Son rétabli', de: 'Ton wieder an', es: 'Sonido activado' },
});
