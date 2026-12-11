# Tavolo della compagnia

È una sessione locale da usare insieme alla scatola e all’app ufficiale. L’app
ufficiale indica cosa succede nell’avventura e la compagnia usa carte, tessere,
miniature e segnalini della scatola. Il PC mostra un riepilogo condiviso e i
telefoni aggiornano le schede. Si registrano a mano i dati utili al gruppo.

## Avvio

Dopo aver installato Node e le dipendenze come indicato nel README, avviare il
tavolo con `npm run start:table`. Il comando compila il tavolo e stampa
l’indirizzo senza aprire il browser. Sul PC che esegue il comando, aprire **http://127.0.0.1:4318/**. Se si usa un indirizzo
Wi-Fi sullo stesso PC, si vede la stessa postazione dei telefoni. I comandi per
governare il tavolo sono disponibili dall’indirizzo locale stampato nel terminale.

1. Preparare l’avventura nell’app ufficiale. Collegare i telefoni alla stessa
   Wi-Fi del PC. Se il sistema lo chiede, consentire l’accesso dalla rete locale.
2. Scegliere l’indirizzo Wi-Fi sul PC e scansionare il QR. Ogni giocatore inserisce
   il proprio nome e conserva il suo codice personale. La vista PC non occupa
   un posto. Se qualcuno entra per errore, scegliete **Libera posto** prima di
   avviare. Indicare il numero di giocatori arrivati e premere **Avvia la partita**.
3. Durante la partita, il PC registra giocatore di turno, round, minaccia e note.
   I telefoni mostrano gli aggiornamenti e permettono al proprietario di segnare
   Ispirazione, Danno e Paura. Per risolvere una prova si usano le carte fisiche.
4. Scegliere **Concludi la partita** e registrare l’esito mostrato dall’app
   ufficiale. **Prepara un’altra partita** apre una nuova sala e conserva
   l’esito precedente nello storico del PC.

**Come si gioca con il tavolo** è sempre disponibile nella pagina. Per le regole
ufficiali, consultare il [manuale di gioco in italiano](https://cdn.svc.asmodee.net/production-asmodeeit/uploads/2022/09/Viaggi_nella_Terra_di_Mezzo.pdf)
e il [compendio completo in inglese](https://images-cdn.fantasyflightgames.com/filer_public/01/a0/01a0c9f7-4427-4113-9406-f53d6bde2ff5/journeys_in_middle-earth_rules_reference.pdf).

## Pausa e ripresa

Il tavolo salva automaticamente sul PC. Per interrompere l’host si usa Ctrl+C.
Si riparte con lo stesso comando, indirizzo e porta. Se il telefono ha perso
l’accesso, usare **Recupera il tuo posto** con il codice salvato. Se cambia
l’indirizzo Wi-Fi, aprire il nuovo indirizzo e recuperare il posto.

Il tablet o telefono che esegue l’app ufficiale conserva la sua partita
separatamente. Su macOS il tavolo salva in `~/Library/Application Support/TavoloCompagnia`,
su Windows in `%LOCALAPPDATA%\TavoloCompagnia` e su Linux in
`${XDG_DATA_HOME:-~/.local/share}/tavolo-compagnia`. Si può usare `TABLE_DATA_DIR`
per scegliere una cartella diversa. Per copiare lo storico su un altro computer,
arrestare l’host prima di copiare la cartella dati.

Usare una rete locale fidata. Una rete ospiti può impedire il collegamento.
`TABLE_PORT` cambia la porta. `TABLE_BIND=127.0.0.1` limita il tavolo al PC per
una prova locale. Il progetto non richiede un account o un pacchetto di carte
per questa modalità.
