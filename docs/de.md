# Lyngdorf

Steuere einen Lyngdorf-Prozessor oder -Verstärker aus Gladys, in deinem lokalen Netzwerk:
Ein/Aus, Lautstärke, Stummschaltung, Quelle, Voicing, RoomPerfect-Position und Zone B der
MP-Prozessoren. Die Integration hält eine Verbindung zum Verstärker offen (TCP-Port 84, das von
Lyngdorf dokumentierte Steuerprotokoll): Eine Änderung mit der Fernbedienung erscheint sofort in
Gladys.

> **Ohne die Hardware entwickelt: Rückmeldungen willkommen.** Die Integration folgt den
> „External Control“-Handbüchern jedes Modells und wurde gegen einen simulierten Verstärker
> getestet. Verhält sich bei dir etwas anders, sag es bitte im Gladys-Forum oder in einem
> GitHub-Issue.

## Was du bekommst

| Modell                                                   | Geräte in Gladys  |
| -------------------------------------------------------- | ----------------- |
| MP-40, MP-50, MP-60 (und Steinway Lyngdorf P100/200/300) | Hauptzone, Zone B |
| TDAI-1120, TDAI-3400                                     | Hauptzone         |
| TDAI-2170 (über eine Seriell-IP-Brücke)                  | Hauptzone         |

Jede Zone hat:

- **Ein/Aus** (ein / Standby);
- **Lautstärke (dB)**, von -80 dB bis zur maximalen Lautstärke der Konfiguration;
- **Stummschaltung**;
- **Quelle**, die am Verstärker gelesene Liste (die Namen deiner Eingänge);
- nur Hauptzone: **Voicing**, **RoomPerfect-Position**, **Audiomodus** (MP) und
  **Audioformat** (was der Verstärker abspielt, MP und TDAI-1120/3400).

Die Listen werden bei jedem Einschalten des Verstärkers neu gelesen: Eine hinzugefügte oder
umbenannte Quelle erscheint ohne weiteres Zutun (keine Aktualisierung des Geräts nötig).

## Konfiguration

1. Lass den Verstärker im **Netzwerk-Standby** (nicht im Tiefschlaf: im Tiefschlaf verlässt er
   das Netzwerk und lässt sich nicht mehr aus der Ferne einschalten). Notiere seine IP-Adresse
   (INFO-Taste der Fernbedienung) und lege sie im Router fest.
2. Öffne in Gladys die Integration, gib die **IP-Adresse** ein, wähle das **Modell** und die
   **maximale Lautstärke (dB)**: Gladys stellt nie eine höhere Lautstärke ein, und der
   Lautstärkeregler endet dort. Standard: -10 dB.
3. Der **TCP-Port** bleibt 84, außer bei einem TDAI-2170 hinter einer Seriell-IP-Brücke (der
   TDAI-2170 hat nur einen seriellen Anschluss; stelle die Brücke auf 115200 Baud, 8N1, rohes TCP).
4. Wähle die **Sprache** der Funktionsnamen (beim Hinzufügen eines Geräts festgelegt).
5. Öffne **Erkennung** und füge die Hauptzone hinzu (und Zone B, wenn du sie nutzt).

## Aktionen

**Verbindung testen** prüft, ob der Verstärker antwortet, und zeigt Modell, Anzahl der Quellen
und ob er eingeschaltet ist.

## Szenen

Aktionen:

- **Lyngdorf: Quelle wiedergeben**: schaltet die Zone bei Bedarf ein, wartet, bis sie an ist,
  wählt die Quelle **nach ihrem Namen** (Groß-/Kleinschreibung egal) und stellt die Lautstärke
  ein, wenn du eine angibst. Ausgaben: Quelle und Lautstärke, für die nächsten Aktionen der Szene.
- **Lyngdorf: Lautstärke ändern**: erhöht oder senkt die Lautstärke um einige dB (z. B. -6, wenn
  es klingelt), innerhalb der maximalen Lautstärke.

Auslöser:

- **Lyngdorf: Verbindung verloren oder wiederhergestellt**: Der Verstärker ist seit einer Minute
  nicht im Netzwerk (`lost`) oder wieder da (`restored`). Der Tiefschlaf nimmt den Verstärker
  vom Netzwerk: Auch das löst ihn aus.

Ein/Aus, Lautstärke, Quelle und die anderen Funktionen lassen sich in Szenen wie bei jedem
Gladys-Gerät setzen und prüfen.

## Dashboard

Das Widget **Lyngdorf-Verstärker** zeigt eine Zone: Live-Lautstärke, Ein/Aus, Quelle, Voicing
und RoomPerfect-Position, mit vier Tasten: Ein/Aus, leiser, lauter (in Schritten von 1, 2, 3
oder 5 dB) und Stumm. Jeder Block lässt sich in den Widget-Einstellungen ausblenden. Das übliche
Geräte-Widget von Gladys funktioniert ebenfalls.

## Grenzen

- **Im Standby ignoriert der Verstärker fast jeden Befehl** (gemessen an einem P200:
  Lautstärke, Stumm, Voicing…). Gladys lehnt sie daher mit einer Meldung ab und sendet nur das
  Einschalten und die Quelle (die einen MP aufweckt). Schalte die Zone zuerst ein oder nutze die
  Szenenaktion „Quelle wiedergeben“.
- Die eigene Einstellung „maximale Lautstärke“ des Verstärkers kann die Lautstärke niedriger
  begrenzen.
- Der Verstärker meldet Lautstärkeänderungen höchstens alle 100 ms.
- Ein Verstärker pro Integration.
- Der TDAI-2170 braucht eine Seriell-IP-Brücke und hat kein Audioformat.

## Fehlerbehebung

- **„Keine Antwort vom Verstärker“**: Prüfe die IP-Adresse, ob der Verstärker im
  Netzwerk-Standby (nicht im Tiefschlaf) ist und ob nichts den TCP-Port 84 blockiert. Wenn eine
  andere App den Verstärker ebenfalls über das Netzwerk steuert, versuche sie zu schließen.
- **Ein Befehl scheitert mit „im Standby“**: Schalte die Zone zuerst ein.
- **Eine Quelle fehlt**: Sie ist vielleicht im Menü des Verstärkers ausgeblendet oder
  deaktiviert; die Liste wird beim nächsten Einschalten neu gelesen.
- Für mehr Details setze `LOG_LEVEL=debug` für die Integration: Jede empfangene Zeile wird
  protokolliert.
