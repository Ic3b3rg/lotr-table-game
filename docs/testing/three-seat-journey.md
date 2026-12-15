# Dal tavolo nuovo alla prima mossa dopo il campo

Prova tecnica ripetibile per [#33](https://github.com/Ic3b3rg/lotr-table-game/issues/33).
Richiede Node 24, dipendenze del progetto e Chrome. Per un eseguibile fuori
dal percorso standard di macOS impostare `LOTR_QA_CHROME`. Togliere eventuali
variabili `LOTR_*_PACK` dalla shell di prova.

```sh
npm run build
node scripts/qa-full-table.mjs
node scripts/qa-full-table.mjs --failure
```

Ogni comando di prova crea un host su porta casuale di loopback e una directory
temporanea. Usa un solo Chrome senza finestre, una vista condivisa da 1440 px e
tre profili personali da 320, 390 e 430 px. Un altro profilo recupera il secondo
posto con il codice della UI. Il test verifica che il recupero lasci invariata
la revisione e usa quel profilo per le mosse successive. Alla fine chiude
profili, browser e host e rimuove i dati temporanei, anche in caso di errore.

## Cosa viene provato

- Ingresso, numero dei giocatori, tre eroi distinti, preparazione e generazione.
  Il PC rileva il copione mancante. Il test installa il pacchetto inventato
  sulla mappa appena generata e verifica che la guida torni a proporre l'avvio.
- Tutte le mosse passano dai controlli della UI. Il test legge la sessione per
  sincronizzare le revisioni, identificare il proprietario delle scelte,
  pianificare i percorsi sulla mappa di prova e controllare gli esiti.
- Nella prova di vittoria il contatore parte da tre. Gli eroi esplorano,
  risolvono gli indizi, passano per Ombra e Riorganizzazione e completano la
  prova cumulativa del covo. La mappa può cambiare a ogni avvio.
- Per la sconfitta la prima scelta porta a una prova che può infliggere due
  Paure. Il primo eroe di prova ha limite Paura uno e le carte Paura della
  prova restano scoperte. Il test verifica la sconfitta dell'eroe, il turno
  dei superstiti e la conclusione all'inizio dell'Ombra.
- Per entrambi gli esiti il test richiede tre assegnazioni di esperienza,
  una sola transizione e un solo ingresso al campo. Ricarica il PC e attende
  che il campo sia visibile. I tre proprietari confermano le scelte, avviano
  la seconda avventura e completano il primo movimento sul nuovo tabellone.

## Limiti

Il catalogo, le istruzioni e le regole specifiche delle due avventure sono
fixture inventate e installate prima dell'avvio. Il test conosce la disposizione
delle destinazioni inventate. Non si può dedurre da questo percorso se tre
principianti su telefoni reali riusciranno a completare la partita originale.
La [prova originale dalla mappa salvata](original-clue-to-camp.md) copre
l'acquisizione di un beneficio, un indizio e la sconfitta fino al campo.
Restano da verificare il percorso originale da tavolo nuovo, la rete Wi-Fi
e il QR su dispositivi fisici.
Con `--owner-stock` il test usa [conteggi espliciti inventati](owner-boon-stock.md)
e verifica il catalogo salvato dopo la preparazione e al campo.
Il salvataggio originale fermo alla terza Ombra rimane separato.
