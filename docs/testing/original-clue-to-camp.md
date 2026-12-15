# Dalla mappa salvata al primo campo con tre giocatori

Il 15 dicembre 2026 la prova su `98126a9` ha raggiunto il minimo UI di
[#89](https://github.com/Ic3b3rg/lotr-table-game/issues/89). La compagnia ha
superato la terza Ombra, risolto un indizio originale e raggiunto il campo
dopo una sconfitta al quinto round. Due indizi erano ancora da risolvere.

## Punto di partenza e metodo

Il PC ha importato dalla UI il salvataggio della mappa già generata, prima
dell'avvio dell'avventura. Tre profili separati hanno recuperato ciascuno il
proprio posto tramite codice. Un solo Chrome senza finestre su macOS, con
PC da 1440 px e viste personali da 320, 390 e 430 px, si è collegato a un
host temporaneo su loopback IPv4. Il pacchetto privato includeva le
[quantità dichiarate dal proprietario](owner-boon-stock.md). Il salvataggio
storico fermo alla terza Ombra è rimasto intatto.

La prova ha usato il selettore di file, i pulsanti e le scelte dell'interfaccia.
Le letture di sessione e gli export hanno permesso di controllare gli esiti.
Nessuna scrittura diretta via API o database, variazione della casualità,
sostituzione di incontri o ripetizione per cambiare l'esito. Una verifica
separata del motore aveva raggiunto il quarto round senza giocare gli indizi.
In fase di preparazione il primo pacchetto era stato rifiutato prima
dell'avvio per un oggetto privo dei dati necessari. Il pacchetto usato
include la relativa definizione e la regola di assegnazione verificate.

## Percorso osservato

| Revisione | Evento | Verifica |
| --- | --- | --- |
| 38–130 | Preparazione, esplorazione e primi tre round | Sette tessere visibili e tre indizi rimanenti prima della terza Ombra. |
| 137–147 | Acquisizione di un beneficio in Ombra | Una copia in custodia e quattro disponibili anche all'inizio del quarto round. |
| 166 | Restituzione del beneficio e due tentativi sullo stesso indizio | Cinque copie di nuovo disponibili. Totali progressivi 1 e 3, contatore ancora a 3. |
| 189–201 | Sconfitta di un eroe, turno dei superstiti e nuova interazione | Il gruppo prosegue con due eroi. Provocazione e Ultimo Sforzo si risolvono prima del ritorno all'indizio. |
| 212 | Risoluzione dell'indizio dopo una conversione con ispirazione | Totale 4. Il segnalino scompare, il contatore passa da 3 a 2, la conoscenza da 1 a 2 e le tessere visibili da 7 a 10. Rimane un'azione. |
| 221 | Sconfitta all'inizio dell'Ombra e arrivo al campo | Una transizione, un ingresso al campo e 3 XP per ciascuno dei tre eroi. |

Durante la guida manuale del browser si sono verificati timeout nel selezionare
controlli, anche dopo l'arrivo al campo. L'ispezione di un segnalino fuori
portata è stata annullata senza spesa. Si è proseguito sullo stesso tavolo.

## Integrità e recupero

Tutti i 14 export superano il validatore dei backup. Il contenuto validato
coincide con quello esportato. Per le revisioni 137, 212 e 221 il PC ha
importato il file in un host vuoto senza pacchetti e ricaricato la pagina.
Il confronto integrale esclude solo generazione, revisione e data di aggiornamento
del tavolo di destinazione. Al rientro nel campo la vista è ancora presente.
Dopo i primi tre confronti l'ultimo host è rimasto in attesa di una connessione
aperta. È stato chiuso il browser dedicato. Una seconda verifica degli stessi
file ha lasciato la pagina prima di fermare ogni host e si è chiusa regolarmente.

| Dato privato | SHA-256 del file |
| --- | --- |
| Mappa prima dell'avvio | `8cffc05eb19f741d9c10da6cb8b8b5e58ac4c5551e345aa94606e50f3a6d1951` |
| Beneficio in custodia | `d7b833f63e44fcbe0ff0965c1881d75407ec2933d0699e5039c55a8fb755b15d` |
| Indizio completato | `a01e50282605bd1a96229d13ceeecd9a3bd9c65c980b0d0afa57e799e076a822` |
| Campo | `f84dd69ac0955f61a5df82232b6c5b741d94a43ffe1a06122e29d2e4017e41da` |

## Limiti per la partita completa

Per [#33](https://github.com/Ic3b3rg/lotr-table-game/issues/33) resta da
collegare il tavolo nuovo a questo percorso con materiali originali. Il
pacchetto provato termina al primo campo. Questa partita non ha raggiunto il
covo, la vittoria o la seconda avventura. Il [percorso da tavolo nuovo con
vittoria e partenza successiva](three-seat-journey.md) usa dati inventati.
Restano da verificare telefoni fisici, QR e Wi-Fi. Per i test di regressione
e i limiti della suite si veda la [verifica dei benefici](owner-boon-stock.md).
