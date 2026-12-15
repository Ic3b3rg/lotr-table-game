# Conteggio dei benefici per la scatola personale

Il 15 dicembre 2026 il proprietario ha comunicato i conteggi della sua scatola
base italiana. Per [#57](https://github.com/Ic3b3rg/lotr-table-game/issues/57)
la fonte è la dichiarazione del proprietario. Manca una conferma dell'editore
per le altre scatole. Il pacchetto storico resta riproducibile con le quantità
irrisolte.

| Tipo | Copie |
| --- | ---: |
| Determinato | 5 |
| Infervorato | 5 |
| Nascosto | 5 |

## Come viene preparato il materiale

Dopo la build, la libreria `dist/physical-resolution-library.mjs` espone
`applyOwnerBoonCounts(raw, input, receipt)`. È un passaggio privato prima
dell'avvio. Il documento `receipt` contiene la versione `owner-boon-counts-v1`,
il campo `baseline` con l'impronta di `compileBoons(raw, input)` e tre interi
positivi in `counts`, con chiavi `determined`, `emboldened`, `hidden`.
La somma deve essere 15. Il programma associa i tipi alle carte per identità,
rifiuta un catalogo diverso e non sovrascrive quantità esistenti o in conflitto.
Nessun valore è preimpostato.

Conservare `canonical(receipt)` dalla libreria map-freeze in `owner-counts.json`
senza aggiungere un ritorno a capo. Il catalogo restituito in `raw` registra
l'hash SHA-256 del documento, il riferimento a ogni campo e le copie numerate.
Conservare `raw` e `boons` in `physical-content.json` e `physical-boons.json`.
Ricompilare i fronti e Ultimo Sforzo sul nuovo catalogo e associare versione
e impronta di `boons` a `manifest.boons` dello scenario prima del congelamento.
Il piano sul PC e il comando di avvio controllano la corrispondenza dei file.
Le partite avviate conservano il materiale salvato, incluse eventuali
quantità ignote. Nessuna modifica alle regole di esaurimento.

## Verifiche

La ricompilazione privata ha riprodotto i tre programmi precedenti prima
di applicare i conteggi. Le istruzioni dei benefici sono rimaste identiche.
La CLI ha esportato la famiglia e il catalogo completo di 60 definizioni
e 92 copie (28 Danno, 28 Paura, 15 benefici e 21 titoli). La ricostruzione
in una seconda cartella ha prodotto file identici.

| Dato | SHA-256 del JSON canonico |
| --- | --- |
| Conteggi | `973c396d32150b01ad441d33df8fc7adfc7b48ae912d805822086ac06eb83234` |
| Catalogo fisico | `001fdfae4c86af6f09d027060afa65329a32d87124f56c018dc4f10f11cdb9cf` |
| Programma dei benefici | `7e81d7c2e1db979d29266bf41a8cf3d1b8734fe7beb6d758a8b8b78d284df184` |

Una prova in memoria ha caricato una copia della mappa originale a tre posti
prima dell'avventura. Dopo 23 comandi di avvio, i tre eroi hanno terminato
i turni senza azioni. La terza Ombra ha superato il controllo della riserva.
Il registro ha superato la verifica di riproduzione fino al round 4, fase
Azione (96 comandi complessivi). Questa prova non riprende la partita
storica interrotta e non dimostra l'acquisizione di un beneficio nella
stessa situazione. Il controllo separato di disponibilità per ciascun tipo
è passato da cinque a due copie con tre assegnazioni e poi di nuovo a cinque.

```sh
npm run build
node --test --test-concurrency=4 tests/boons-*.test.mjs tests/physical-content*.test.mjs tests/combat-preflight*.test.mjs
node scripts/qa-full-table.mjs --owner-stock
```

Le prove HTTP con dati inventati confrontano la stessa Ombra con riserva
ignota (409 e stato invariato) e con conteggi espliciti (200).
Il test UI usa un tavolo nuovo con contenuti inventati, una vista condivisa
e tre profili indipendenti. La prova della partita originale da un tavolo
nuovo resta in [#33](https://github.com/Ic3b3rg/lotr-table-game/issues/33).

Il 15 dicembre sono passati 122 test mirati, build, controllo dei tipi,
formato e controllo del diff. Con poco spazio disco disponibile non è
stata eseguita l'intera suite. La prima prova UI si è fermata al comando
del covo dopo i tre indizi. Il test cercava il suffisso del nome della
casella. Ora identifica il segnalino visibile per casella e tipo di incontro
e controlla il pulsante di conferma. La causa del primo timeout resta
incerta. La seconda prova ha raggiunto la vittoria, assegnato esperienza
a tre eroi, verificato lo stesso catalogo al campo (revisione 110) e
completato il primo movimento nella seconda avventura (revisione 138).
Chrome senza finestre ha chiuso i cinque contesti, incluso il recupero del
secondo posto. Non sono stati usati dispositivi fisici.

La [prova con i materiali originali](original-clue-to-camp.md) segue una
copia dalla riserva alla custodia e alla restituzione durante la partita.
