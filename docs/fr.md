# Lyngdorf

Pilotez un processeur ou un amplificateur Lyngdorf depuis Gladys, sur votre réseau local :
marche, volume, sourdine, source, voicing, position RoomPerfect, et zone B des processeurs MP.
L'intégration garde une connexion ouverte avec l'amplificateur (port TCP 84, le protocole de
commande documenté par Lyngdorf) : un changement fait à la télécommande apparaît aussitôt dans
Gladys.

> **Développée sans le matériel : vos retours sont les bienvenus.** L'intégration suit les
> manuels « External Control » de chaque modèle et a été testée face à un amplificateur simulé.
> Si quelque chose se comporte autrement chez vous, dites-le sur le forum Gladys ou dans une
> issue GitHub.

## Ce que vous obtenez

| Modèle                                                  | Appareils dans Gladys   |
| ------------------------------------------------------- | ----------------------- |
| MP-40, MP-50, MP-60 (et Steinway Lyngdorf P100/200/300) | Zone principale, zone B |
| TDAI-1120, TDAI-3400                                    | Zone principale         |
| TDAI-2170 (via une passerelle série-IP)                 | Zone principale         |

Chaque zone a :

- **Marche** (allumé / veille) ;
- **Volume (dB)**, de -80 dB jusqu'au volume maximal de la configuration ;
- **Sourdine** ;
- **Source**, la liste lue sur l'amplificateur (les noms donnés aux entrées) ;
- zone principale seulement : **Voicing**, **Position RoomPerfect**, **Mode audio** (MP) et
  **Format audio** (ce que joue l'amplificateur, MP et TDAI-1120/3400).

Les listes sont relues à chaque allumage de l'amplificateur : une source ajoutée ou renommée
apparaît sans rien faire (pas de mise à jour de l'appareil).

## Configuration

1. Sur l'amplificateur, gardez la **veille réseau** (pas la veille profonde : en veille profonde,
   l'amplificateur quitte le réseau et ne peut plus être allumé à distance). Notez son adresse IP
   (touche INFO de la télécommande) et fixez-la dans votre box.
2. Dans Gladys, ouvrez l'intégration, saisissez l'**adresse IP**, choisissez le **modèle** et le
   **volume maximal (dB)** : Gladys ne règle jamais un volume plus fort, et le curseur du volume
   s'arrête là. Par défaut, -10 dB.
3. Le **port TCP** reste 84, sauf pour un TDAI-2170 derrière une passerelle série-IP (le
   TDAI-2170 n'a qu'un port série ; réglez la passerelle en 115200 bauds, 8N1, TCP brut).
4. Choisissez la **langue** des noms des fonctionnalités (fixés à l'ajout d'un appareil).
5. Ouvrez **Découverte**, ajoutez la zone principale (et la zone B si vous l'utilisez).

## Actions

**Tester la connexion** vérifie que l'amplificateur répond et affiche son modèle, son nombre de
sources et s'il est allumé.

## Scènes

Actions :

- **Lyngdorf : écouter une source** : allume la zone si besoin, attend qu'elle soit allumée,
  choisit la source **par son nom** (sans tenir compte des majuscules), puis règle le volume si
  vous en donnez un. Sorties : la source et le volume, pour les actions suivantes de la scène.
- **Lyngdorf : changer le volume** : monte ou baisse le volume de quelques dB (par ex. -6 quand on
  sonne à la porte), dans la limite du volume maximal.

Déclencheur :

- **Lyngdorf : connexion perdue ou rétablie** : l'amplificateur a quitté le réseau depuis une
  minute (`lost`), ou il est revenu (`restored`). La veille profonde retire l'amplificateur du
  réseau : elle le déclenche aussi.

Marche, volume, source et les autres fonctionnalités se règlent et se testent aussi dans les
scènes comme pour tout appareil Gladys.

## Tableau de bord

Le widget **Ampli Lyngdorf** affiche une zone : le volume en direct, la marche, la source, le
voicing et la position RoomPerfect, avec quatre boutons : marche, volume moins, volume plus (par
pas de 1, 2, 3 ou 5 dB) et sourdine. Chaque bloc peut être masqué dans les réglages du widget. Le
widget d'appareil habituel de Gladys fonctionne aussi.

## Limites

- **En veille, l'amplificateur ignore presque toutes les commandes** (mesuré sur un P200 :
  volume, sourdine, voicing…). Gladys les refuse donc avec un message, et n'envoie que l'allumage
  et la source (qui réveille un MP). Allumez d'abord la zone, ou utilisez l'action de scène
  « écouter une source ».
- Le volume peut être plafonné plus bas par le réglage « volume maximal » de l'amplificateur.
- L'amplificateur signale les changements de volume au plus toutes les 100 ms.
- Un amplificateur par intégration.
- Le TDAI-2170 demande une passerelle série-IP, et n'a pas de format audio.

## Dépannage

- **« Pas de réponse de l'amplificateur »** : vérifiez l'adresse IP, que l'amplificateur est en
  veille réseau (pas en veille profonde) et que rien ne bloque le port TCP 84. Si une autre
  application pilote aussi l'amplificateur par le réseau, essayez de la fermer.
- **Une commande échoue « en veille »** : allumez d'abord la zone.
- **Une source manque** : elle est peut-être masquée ou désactivée dans le menu de
  l'amplificateur ; la liste est relue au prochain allumage.
- Pour plus de détails, réglez `LOG_LEVEL=debug` sur l'intégration : chaque ligne reçue est
  journalisée.
