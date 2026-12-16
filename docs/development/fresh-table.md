# Prima avventura da un tavolo nuovo · #33

## Ingresso e ripresa

1. Sul PC avviare l’host con una cartella dati dedicata e aprire l’indirizzo stampato nel terminale. Collegare i telefoni alla stessa rete privata. Il PC mostra QR, guida, mappa e strumenti di ripristino senza prendere un posto.
2. Ogni giocatore inquadra il QR e conserva il codice ricevuto. Un partecipante conferma il gruppo di tre. Ognuno sceglie un eroe libero. Per la mappa prestabilita la scheda mostra dotazione e ruolo associati.
3. Confermare la preparazione, creare la mappa e avviare l’avventura. Seguire il nome indicato dal tavolo. Le decisioni spettano al telefono di quel giocatore. La guida spiega la Scoperta iniziale, le prove e le conversioni.
4. Al campo, completare e confermare la scelta di tutti e tre prima di partire. Per una pausa attendere la conferma dell’azione. La sessione si salva sul PC. Per cambiare dispositivo usare il codice personale. Conservare il backup in privato.

## Installazione privata

Dopo la build, impostare questi percorsi assoluti nell’ambiente del processo host. I materiali restano fuori dal repository.

| Variabile | Contenuto |
| --- | --- |
| `LOTR_DATA_DIR` | Cartella persistente del gruppo, inizialmente vuota |
| `LOTR_CONTENT_PACK` | Catalogo e risorse locali |
| `LOTR_PHYSICAL_PACK` | Catalogo fisico con programmi associati e riserva verificata |
| `LOTR_RULES_DIR` | Manuali locali della guida |
| `LOTR_GENERATOR_PACK` | Generatore verificato per il catalogo |
| `LOTR_ADVENTURE_PACK` | Documento privato `fixed-journey-v1` |

Eseguire `node dist/host.mjs`. Lasciare libere le variabili del vecchio scenario e della mappa statica. Senza `LOTR_ADVENTURE_PACK` rimane il comportamento abituale del generatore.

Il documento contiene `version`, `reference` (proiezione della mappa), `scenario` (programma prima dell’avvio) e `weaknesses` (definizioni di combattimento senza effetti, per tutte le debolezze del catalogo). Non importa credenziali, turni o mazzi di una vecchia partita. Il PC riproduce la mappa prima di offrire il gruppo, poi il worker la genera con i tre nuovi proprietari. Il seed è esplicito, la mappa è sempre la stessa. Il confronto integrale ammette solo la sostituzione delle identità e le impronte che ne conseguono. Ruoli, copie e ordine degli eroi dipendono dalla configurazione, indipendentemente da chi sceglie per primo. La preparazione mescola i mazzi e distribuisce le debolezze. Il programma viene ricompilato sulle tre carte effettivamente assegnate.

## Controlli sul campo

La riserva dichiarata verificata deve combaciare per tipo con il programma fisico compilato e salvato. L’host controlla prima dell’avvio e della partenza. I vecchi salvataggi con riserva ignota conservano i propri limiti. I dati sintetici storici restano separati.

Per il primo schieramento della seconda avventura, due record originali di bonus mancano del costo per la taglia uno e un terzo ha una taglia ripetuta. L’eccezione richiede le impronte dei tre record completi e una riserva verificata. Non si aggiungono costi né si elimina un bonus. Il calcolo usa la prima riga corrispondente e restituisce −1 quando manca. La selezione esclude i costi negativi, la crescita del gruppo calcola la differenza dei costi. Riferimenti locali verificati per GetCost, GetEligibleBonuses e TryAddFigure, rispettivamente 06000d7f, 06000c41 e 0600112b. Vedi anche [contratto dello scontro](../research/second-shadow-combat-runtime-contract.md) e [passaggio dal campo](../research/first-camp-transition-runtime-contract.md).

## Verifica ripetibile con dati inventati

```sh
npm run build
node --test --test-concurrency=2 tests/fresh-table.test.mjs tests/boons-owner.test.mjs tests/store-validation.test.mjs tests/map-generation.test.mjs tests/camp-departure-source.test.mjs
```

I test coprono anche contesa simultanea di un eroe, ritrasmissione della richiesta accettata, cambio di seed, composizione errata, incongruenze nelle quantità e invalidazione della cache a parità di revisione. Il server conserva la risposta pubblica solo finché stato serializzato e ricevute coincidono integralmente.

## Verifica su materiali personali della scatola base

Prova locale in Chrome senza finestre visibili. Un PC a 1440 px e tre profili indipendenti a 320, 390 e 430 px sullo stesso Mac. Le azioni passano dai comandi della UI. Le letture diagnostiche confrontano stato pubblico, ricevute ed esportazioni. Ogni tavolo parte vuoto. La distribuzione delle Debolezze, le mescolate e le pescate cambiano tra le partite. La mappa è sempre quella dichiarata all’ingresso.

- Posti e recupero. Due profili hanno scelto lo stesso eroe simultaneamente. Una sola scelta è passata. Dopo l’aggiornamento sono stati assegnati tre posti distinti senza un costo doppio. Recuperato un posto su un altro profilo dopo le prove di Spirito.
- Prima partita. Un comando applicato è stato segnalato come scaduto dal client. Dopo la correzione dei tempi di risposta è stata riaperta la stessa partita alla revisione 54, con i codici esistenti. Esplorazione, combattimento, conversioni, indizio, sconfitte degli eroi e Ombra hanno portato al campo alla revisione 235. Tre punti esperienza per eroe. Dopo conferma del gruppo e Scoperta, la mappa successiva aveva dieci caselle. Il movimento alla revisione 264 ha consumato una sola azione. Ripristinate dalla UI le copie 54, 235, 240 e 264 su host vuoti senza pacchetti, confrontando i dati e le ricevute dopo il cambio di generazione.
- Seconda partita. La preparazione di una carta Paura di un altro eroe impediva di risolvere un segnalino Minaccia. Proseguendo con altre azioni si è arrivati al covo e alla sconfitta. La correzione verifica l’effetto fisico e la sua provenienza anche durante l’interazione. Un marcatore da solo resta insufficiente.
- Terza partita su tavolo nuovo con gli effetti di preparazione abilitati. Il segnalino Minaccia è stato risolto con due conversioni e un beneficio. La Minaccia è passata da 17 a 13. Le tre ricerche hanno aperto il covo al quinto round. Due interazioni, con provocazioni e un Ultimo Sforzo riuscito grazie alla sostituzione delle carte, hanno lasciato il totale a 3. Al sesto round, dopo le provocazioni e la lettura privata, gli altri 3 successi hanno portato il totale a 6, oltre il limite di 4. Vittoria e ingresso unico al campo alla revisione 326, quattro punti esperienza per eroe. Dopo la ricarica del PC i tre giocatori hanno confermato i ruoli e la partenza è avvenuta alla revisione 331.
- Invito. In una prova separata su loopback con interfaccia di rete simulata, il QR è stato caricato e il relativo link con l’identificativo della sessione ha aperto i tre profili. Verificati anche la guida, i collegamenti ai quattro PDF locali e la lettura del manuale e del compendio. Restano da provare la scansione con una fotocamera e i dispositivi fisici su Wi-Fi.

## Esiti e limiti

| Percorso | Primo turno A1 | Campo | Partenza | Primo turno A2 | Primo movimento A2 |
| --- | --- | --- | --- | --- | --- |
| Sconfitta | 34 | 235 | 240 | 261 | 264 |
| Vittoria | 34 | 326 | 331 | 352 | 355 |

I numeri sono le revisioni di ciascuna partita. In entrambi i percorsi i giocatori sono rimasti gli stessi. Il primo movimento sulla mappa di battaglia ha cambiato casella e consumato una sola azione. Sul terzo tavolo sono state ripristinate le copie 162, 261, 326 e 355 su host vuoti senza pacchetti. Il confronto esclude solo generazione, revisione e ora di aggiornamento del tavolo ripristinato. La verifica di una copia lunga può richiedere alcuni minuti. Il client che effettua il ripristino sospende gli aggiornamenti periodici e sincronizza il tavolo al termine.

Il controllo separato di 36 esportazioni dei tre tavoli (11, 10 e 15 copie) ha verificato schema, storico, unicità delle richieste, identità dei proprietari, riserva e continuità delle ricevute. La revisione della ricevuta di generazione segue la mappa fino al passaggio di avventura. Il codice non riscrive i salvataggi storici privi delle nuove capacità.

L’accettazione riguarda una mappa, tre eroi con le loro dotazioni iniziali e il passaggio al primo turno della seconda avventura. Non copre ogni incontro opzionale, ogni combinazione di carte o la campagna completa. Alcune finestre restano limitate, fra cui la lettura anticipata quando cambierebbe la copertura dei costi, e lo scarto facoltativo di fine turno della carta con premio di preparazione. Questa prova non certifica la parità del generatore con Unity. I dati personali, gli asset e le copie delle partite restano fuori da Git.

## Seconda avventura sul tavolo a tre (issue #153)

Il pacchetto personale esteso include fin dall'inizio la battaglia, i gruppi, i terreni, le attivazioni, le soglie e le conseguenze. I salvataggi precedenti conservano i propri dati. Per verificare la nuova configurazione si parte da un tavolo vuoto e si usa una cartella dati separata.

Una prova su un singolo Mac via HTTP locale ha usato Chrome senza finestre visibili, la vista comune da 1440 px e tre identità distinte da 320, 390 e 430 px. Gli input sono passati dall'interfaccia. Non sono stati provati telefoni fisici o una rete Wi-Fi.

| Passaggio | Revisione |
| --- | ---: |
| Primo turno della prima avventura | 34 |
| Primo campo dopo la sconfitta | 153 |
| Partenza dalla preparazione del campo | 158 |
| Primo turno in battaglia | 179 |
| Movimento in battaglia | 182 |
| Secondo campo dopo la sconfitta in battaglia | 221 |

Il percorso ha mantenuto le stesse identità anche dopo la riapertura del tavolo. Una copia della revisione 179 è stata ripristinata dall'interfaccia su un host vuoto privo dei pacchetti e confrontata con lo stato esportato, escludendo generazione, revisione e ora di aggiornamento. Al secondo campo il tavolo indica la terza avventura come prossima e ne richiede i materiali. Questa prova non copre la vittoria in battaglia né l'intera campagna.

### Prima soglia della battaglia

Ripartendo dalla stessa revisione 179, due eroi hanno raggiunto caselle diverse e il terzo è rimasto al punto di ingresso. Al secondo round la Minaccia è salita a 14. La prima soglia ha selezionato un solo eroe attivo. Il nome mostrato, il proprietario della prova di Agilità e il destinatario dei due danni coincidevano. La compagnia ha poi raggiunto il round 3 alla revisione 249. Una copia della revisione 239 con la prova aperta è stata ripristinata su un altro host vuoto senza pacchetti. Il confronto integrale ha confermato il bersaglio e le carte già rivelate.

La scelta usa un flusso casuale deterministico dedicato all'effetto. Il controllo preventivo verifica le possibili prove su una copia senza consumare carte o fissare il bersaglio. Un'abilità facoltativa indisponibile può essere saltata senza pagarne il costo. Le reazioni obbligatorie non gestite continuano a impedire l'azione.

Per ripetere i controlli automatici con dati inventati dopo `npm run build` eseguire

```sh
node --test --test-concurrency=3 tests/battle-rounds-*.test.mjs tests/battle-combat-negative.test.mjs tests/battle-combat-source.test.mjs tests/battle-combat-review.test.mjs tests/battle-test-terrain-negate.test.mjs tests/combat-preflight.test.mjs tests/boons-stock.test.mjs
```
