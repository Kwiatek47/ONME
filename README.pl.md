# ONME · Instrukcja po polsku

Wirtualna przymierzalnia reprezentacji Polski, polskojęzyczna stylistka i koszyk z kodem QR. Aplikację uruchamia **laptop zespołu**. Chrome na Stand PC i telefon korzystają z jednego adresu HTTPS. Backend FastAPI obsługuje również skompilowany frontend React. Komunikacja z urządzeniami odbywa się wyłącznie po stronie serwera.

## Uruchomienie ze źródeł

Zainstaluj Python 3.11+ z venv i pip oraz Node.js 24 z npm. Po pobraniu repozytorium uruchom:

```bash
python3 start.py
```

W Windows użyj `py -3 start.py`. Pierwszy start tworzy środowisko .venv, instaluje pakiety i buduje frontend w dist. Po zmianach frontendu uruchom ponownie `npm run build`. Po zmianach w .env zrestartuj serwer. Aby zatrzymać serwer, użyj Ctrl+C.

Domyślnie działa [kiosk na laptopie](http://127.0.0.1:3000) i [panel administratora](http://127.0.0.1:3000/admin). W terminalu zobaczysz losowy PIN, jeśli nie ustawiono go w .env. Kiosk nie wymaga logowania. Do przekazania koszyka lub zdjęcia na telefon potrzebny jest wspólny adres HTTPS.

## Rozmowa przez ElevenLabs

[Instrukcja uruchomienia Oli, rozmowy i prywatność](KIOSK.md#ola-w-elevenlabs). Uzupełnij ELEVENLABS_API_KEY i ELEVENLABS_AGENT_ID w lokalnym pliku .env, uruchom serwer ponownie i naciśnij **Mów** w zakładce **Stylistka AI**. Głos i rozmowa są przetwarzane przez ElevenLabs po uruchomieniu mikrofonu. Pozostałe wskazówki o Whisper i Piper dotyczą trybu bez skonfigurowanego agenta.

## Próba na jednym laptopie

Polecenie `python3 start.py --local-voice` (Windows `py -3 start.py --local-voice`) doinstaluje silniki mowy na CPU i pobierze do `data/voice` około 242 MiB modeli Gosia i Whisper small Q5_1. Po pobraniu serwer weryfikuje sumy SHA-256. Kolejne uruchomienia z tą samą opcją używają plików lokalnych. Przetestowano z Pythonem 3.12 na Linux. Jeżeli na danej platformie nie ma odpowiednich bibliotek, uruchom standardowe `start.py`, aby użyć usług organizatora lub trybu tekstowego.

Do próby z całkowicie odłączonym sprzętem organizatora możesz wyczyścić w `.env` pola `MODEL_HOST=`, `LLM_BASE_URL=` i `SENSOR_HOST=`. Bez Ollamy odpowiedzi powstają według lokalnych reguł katalogowych. Jeśli chcesz wtedy testować QR, podaj też `PUBLIC_APP_URL` z adresem LAN laptopa. Żaden tryb nie wymaga Nebiusa.

Do podglądu 3D wystarczą aktualny Chrome z WebGL 2 i kamera RGB. Blender i Node.js są potrzebne tylko do zmian źródeł. Na laptopie możesz zacząć bez kamery. Wybierz koszulkę i dotknij **Obejrzyj w 3D**. Przesuń model palcem, myszą albo użyj przycisków kierunku.

## Dopasowanie na meczu

Po włączeniu kamery stań przodem na dwie sekundy, tak aby było widać barki i biodra. Po wypełnieniu paska możesz się obracać. Aby powtórzyć kalibrację bez wyłączania kamery, wybierz **Skan 3D → Dopasuj ponownie**. Pełny pomiar z przodu i z boku jest opcjonalny. Wybierz **Skan 3D → Dobierz rozmiar** i ustaw wzrost. Zadbaj o widoczność stóp. Po skanie lustro wykorzysta proporcję obu ujęć podczas obrotu.

Pod rozmiarami produktu znajdziesz **Twoje wymiary**. Wystarczy obwód klatki lub biustu. Talia, wzrost i odległość między barkami pomagają dopasować model. Możesz zostawić dowolne pole puste. **Tylko wymiary** zmienia symulację bez wybierania rozmiaru. Dane z formularza i skanu pozostają w pamięci przeglądarki do resetu lub końca sesji. Zatwierdzony rozmiar literowy może trafić do preferencji i koszyka.

W panelu skanu rozmiar odzieży na płasko jest oznaczony jako szacunkowy. [Opis parametrów modelu i test z nagraniem](FITTING.md).

## Przygotowanie fizycznego stanowiska

1. Podłącz laptop, kiosk i telefon do tej samej zaufanej sieci. Skopiuj .env.example jako .env, ustaw APP_HOST na adres LAN laptopa, KIOSK_HTTPS=true i PUBLIC_APP_URL na pełny adres HTTPS laptopa z portem (np. `https://kiosk.example.org:3000` po podstawieniu własnej nazwy). Bez ścieżki.
2. Uruchom ponownie aplikację. Upewnij się, że telefon może połączyć się z laptopem. Do pracy poza laptopem używaj zaufanego certyfikatu TLS.
3. Zezwól na połączenia przychodzące TCP na APP_PORT z lokalnej sieci stanowiska. Sprawdź na telefonie i Stand PC adres pokazany przez laptop z dopiskiem `/api/health`. Jeśli nie odpowiada, sprawdź port, zaporę, adres i izolację sieci. Nie wystawiaj serwera demonstracyjnego do internetu.
4. Uruchom Chrome na Stand PC pod pokazanym adresem HTTPS bez ścieżki. Zweryfikuj tożsamość serwera i poprawność certyfikatu na obu urządzeniach. Serwer generuje certyfikat w data/cert.pem na 90 dni dla bieżących adresów. Po zmianie adresu ponów weryfikację. Gdy polityka Chrome blokuje media mimo akceptacji ostrzeżenia, użyj zaufanego certyfikatu lokalnego i upewnij się, że strona ma bezpieczny kontekst. Klucz data/key.pem zostaje tylko na laptopie.
5. Otwórz /admin, wpisz PIN z terminala i sprawdź urządzenia. Status CONNECTED oznacza poprawną odpowiedź próbną, DISCONNECTED brak odpowiedzi lub błąd, NOT CONFIGURED pusty host lub port. Sprawdź wybrany model oraz bazowy adres QR. Przed pokazem przetestuj odpowiedź głosową oraz jeden zakup z telefonu.
6. Wróć do strony głównej. Włącz pełny ekran ikoną w nagłówku lub F11. Ustaw kamerę na wprost, tak aby było widać głowę, barki i biodra, przy równomiernym oświetleniu. Zezwól w Chrome na kamerę i mikrofon po wybraniu odpowiednich przycisków. Gdy Chrome nie widzi urządzenia, sprawdź uprawnienia systemowe i czy kamery nie używa inna aplikacja. Alternatywnie użyj zdjęcia PNG, JPEG lub WebP.

## Pionowy stand i pokaz dla jury

Na Stand PC ustaw orientację pionową w systemie, skalę strony 100% i pełny ekran Chrome. Wejdź na stronę główną pod adresem LAN laptopa. Układ sam dopasuje się do proporcji wyświetlacza. Projekt zakłada ekran około 9:16. Na poziomym laptopie możesz zobaczyć [symulację kiosku 1080 × 1920](http://127.0.0.1:3000/?kiosk=1). Dopisek `?kiosk=1` służy wyłącznie do prezentacji. Na rzeczywistym kiosku korzystaj z `/`.

1. Podejdź do stanowiska. Czujnik zmienia zaproszenie po wykryciu osoby w odległości poniżej 170 cm. Przed pierwszym dotknięciem ekran nie wydaje dźwięku. Kamera i mikrofon wymagają osobnych działań.
2. Wybierz na ekranie zdjęcie produktu lub **Wybierz produkt**. Przesuwaj kolekcję palcem w poziomie albo użyj strzałek. Możesz kupić produkt bez kamery. **Zacznij od kamery** prowadzi bezpośrednio do instrukcji ustawienia się przed lustrem.
3. Naciśnij **Włącz kamerę** lub wczytaj zdjęcie. Stań przodem na dwie sekundy z widocznymi barkami i biodrami. Gdy pojawi się „Sylwetka wykryta”, możesz zatrzymać kadr przyciskiem pauzy. **Dopasuj** otwiera duży podgląd i korektę szerokości oraz położenia. Zacznij od białej koszulki. Naciśnij **Porównaj** i wybierz koszulkę wyjazdową. Wyłącz porównanie, pozostawiając Noble Red. W trybie **3D** obróć się powoli. Aby obejrzeć plecy, wybierz **Skan 3D → Zobacz plecy**, obróć się tyłem, poczekaj na komunikat i wróć przodem do ekranu. Wznów kamerę przyciskiem odtwarzania. Opcja **Dobierz rozmiar** prosi o wzrost i pokazanie całej postaci przodem i bokiem. Rozmiar trafia do wyboru dopiero po potwierdzeniu.
4. Naciśnij **Stylistka AI**. Możesz też zacząć od **Porozmawiaj ze stylistką** już na ekranie powitalnym. W trybie ElevenLabs naciśnij **Mów** i poczekaj na powitanie Oli. Po rozmowie wybierz **Rozłącz**. W trybie lokalnym stylistka powita Cię głosem, jeśli jest dostępny. W tym trybie naciśnij **Mów**, powiedz „Dobierz mi zestaw na mecz reprezentacji, mam budżet 600 zł” i zakończ kwadratem **Wyślij**. Po 18 sekundach nagranie kończy się automatycznie. Możesz przerwać lub powtórzyć odtwarzanie odpowiedzi.
5. Dopytaj „A coś tańszego?” albo „Jakie rozmiary?”. Rozmowa uwzględnia aktualny produkt. Pierwsza rekomendacja pojawia się w lustrze. W hałasie skorzystaj z gotowych pytań lub klawiatury ekranowej pod ikoną klawiatury. W zakładce **Preferencje** ustaw m.in. rozmiar i budżet. Przejście do kolekcji zachowuje historię rozmowy.
6. Dodaj proponowane produkty. Dla koszulki wyjazdowej, bluzy Club i szalika suma w katalogu wynosi 555,97 zł. Jeśli nie podano rozmiaru, domyślny wybór to M lub pierwszy dostępny wariant. Zmień rozmiary i ilości w koszyku. **Przymierz zestaw** pokazuje zewnętrzną warstwę ubrania i dodatki. Wróć do **Mój zestaw** i naciśnij **Przejdź do zakupu**.
7. Zeskanuj QR telefonem. Sprawdź produkty, rozmiary i sumę, następnie potwierdź zakup demo. Płatność jest symulowana, bez pobierania pieniędzy i danych kart. Linki R-GOL otwierają pojedyncze produkty bez synchronizacji koszyka. Kiosk wykryje potwierdzenie otwartego zamówienia i zakończy sesję. Możesz też zakończyć ją ręcznie.

## Konfiguracja urządzeń

Plik .env jest opcjonalny. Wartości domyślne pochodzą z [.env.example](.env.example). Pierwszeństwo mają zmienne procesu, następnie .env, potem .env.example. Nie zapisuj sekretów w .env.example. Domyślnie serwer nasłuchuje na 127.0.0.1:3000. Ustaw KIOSK_HTTPS=true na stanowisku. Nie jest potrzebne SSH do GB10.

| Usługa | Konfiguracja | Kontrola i działanie |
| --- | --- | --- |
| Ollama | własny host, port 11434 | GET /api/tags, POST /api/chat, odpowiedź NDJSON. Preferowany model określa LLM_MODEL, w razie braku pierwszy model inny niż embedding. |
| Whisper | własny host, port 8080 | GET / oraz POST /inference, język pl. AudioWorklet tworzy WAV mono PCM16 do 18 sekund. |
| Piper | własny host, port 5000 | GET /voices i GET /tts. Domyślny głos gosia, zdania do 540 znaków, odtwarzanie PCM16 według X-Sample-Rate. |
| Czujnik | własny host, port 8765 | GET /health, /distance, /stream. Zdarzenia SSE obsługuje kiosk. |

LLM_BASE_URL może wskazać inny **lokalny** serwer zgodny z Ollama zamiast MODEL_HOST i MODEL_PORT. LLM_MODEL ustawia preferencję. LLM_API_KEY jest opcjonalnym tokenem proxy, LLM_TIMEOUT_SECONDS ogranicza czas odpowiedzi. Niedostępny model lub błędna odpowiedź uruchamiają reguły lokalne. Stan usług jest odświeżany co 30 sekund. W razie braku Pipera przeglądarka może wykorzystać zainstalowany polski głos lokalny. Bez Whisper pozostają pytania dotykowe i tekstowe. Własny dostawca płatności może zaimplementować PaymentProvider w backend/shop.py. Dołączony jest wyłącznie DemoPayment. Brak płatności Stripe.

Bez ustawień ElevenLabs aplikacja może korzystać ze skonfigurowanych usług głosowych stanowiska. Opcja `--local-voice` uruchamia je w procesie aplikacji. Modele głosowe są pobierane osobno. Wersję chmurową opisuje [README](README.md).

## Dane, ograniczenia i obsługa

[Skanowanie sylwetki, źródła i próba na stanowisku](FITTING.md). MediaPipe i Three.js działają w przeglądarce. Sześć modeli z Blendera ma szkielet, przód, tył, rękawy i własne materiały. Położenie stawów oraz kontur odzieży na pięciu wysokościach sterują modelem. Segmentacja rozróżnia m.in. skórę, ubranie i włosy. Kadr jest wspólny dla obu porównywanych produktów. Podgląd 2D pozostaje dla akcesoriów i na wypadek awarii 3D. Szacunek rozmiaru zależy od wzrostu, ubrania i ustawienia kamery. Przy obrocie bokiem i zasłonięciach mogą wystąpić przesunięcia. Kamera nie identyfikuje osób. Obraz przymiarki jest przetwarzany lokalnie. Wyłącznie po wybraniu „Pokaż kod QR” do serwera trafia jeden zaakceptowany kadr. [Instrukcja zdjęcia kibica](KIOSK.md#zdjęcie-kibica-przez-qr). Audio przekazywane jest do lokalnego Whisper, tekst i wybory do lokalnej Ollamy, odpowiedzi głosowe do Pipera. Sprawdź zasady retencji samych usług u organizatora.

Sesja czyści obraz, rozmowę i koszyk po zakończeniu, domyślnie po 180 sekundach bezczynności lub po 14 sekundach nieobecności i bezczynności przy aktywnym czujniku. Kod QR zakupu pozostaje ważny przez 30 minut, by można było dokończyć zakup po odejściu od kiosku. Każdy kod jest osobną kopią zestawu. Wygasłe kopie są usuwane przy generowaniu kolejnego kodu. Nie udostępniaj adresów zamówień osobom postronnym.

SQLite w data/shop.db przechowuje anonimowe zdarzenia, kopie koszyków QR i zamówienia demo. Panel pokazuje konwersję zakupów na rozpoczęte sesje, konwersję zakupów na otwarcia stron z QR, średnią wartość i rankingi. Odświeżenie zakupu na telefonie jest kolejnym otwarciem. Odpytywanie przez kiosk nie zwiększa otwarć. Do prób ustaw DATA_DIR na osobny katalog, żeby zachować osobne statystyki. Panel z PIN-em i lokalny certyfikat są przeznaczone do pokazu w zaufanej sieci.

Katalog i źródła są w [backend/products.json](backend/products.json) i [NOTICE.md](NOTICE.md). Ceny są migawką, rozmiary nie potwierdzają stanu magazynowego. Własne obrazy i nakładki dodaj do public/products. Identyfikatory są kluczami reguł w backend/stylist.py. Po zmianie klubu sprawdź te reguły, treści, grafikę public/hero.png, znak public/mark.svg i kolory w src/style.css.

## Kompilacja i testy

Do zmian we frontendzie użyj Node.js 22.12+ lub 24 i npm. Serwer obsługuje wynik budowania w dist.

```bash
npm ci
npm run build
python3 start.py
```

Testy API używają bazy tymczasowej, sztucznych odpowiedzi urządzeń i dekodera QR. Dla testów przeglądarki potrzebne są Chromium i FFmpeg. Przykład na Linux lub macOS po pierwszej instalacji

```bash
.venv/bin/python -m pip install -r requirements-test.txt
.venv/bin/python -m pytest -q tests
# Uruchom oddzielny serwer testowy
DATA_DIR=data/test KIOSK_HTTPS=true APP_PORT=3010 MODEL_HOST='' STT_HOST='' TTS_HOST='' .venv/bin/python run.py
```

W drugim terminalu, z lokalnym pionowym zdjęciem osoby stojącej przodem, od głowy do stóp

```bash
export TEST_ORIGIN=https://localhost:3010
.venv/bin/python tests/e2e.py /sciezka/sylwetka.jpg
.venv/bin/python tests/scanner.py /sciezka/sylwetka.jpg
.venv/bin/python tests/measurements.py /sciezka/sylwetka.jpg
.venv/bin/python tests/voice.py
.venv/bin/python tests/spatial.py /sciezka/przod.jpg /sciezka/tyl.jpg
```

Gdy brak Chromium w PATH, zainstaluj przeglądarkę testową poleceniem `.venv/bin/python -m playwright install chromium`. Domyślny test odczytuje QR z obrazu i sprawdza ścieżkę na TEST_ORIGIN. Zmienna TEST_LAN=1 włącza otwarcie pełnego adresu LAN z kodu. Test E2E generuje zamówienie demo. Test głosu używa sztucznego mikrofonu i odpowiedzi usług testowych.

Test skanera używa lokalnego zdjęcia na tle 16:9 i symuluje ruch, utratę osoby oraz powrót. Sprawdza też pauzę, korekty, wyłączenie kamery i awarię modelu segmentacji. Testy samej geometrii uruchomisz poleceniem `node --experimental-strip-types --test tests/geometry.mjs` w Node.js 22.6 lub nowszym.

Test `spatial.py` wymaga pełnej sylwetki od głowy do stóp w obu ujęciach. Uruchamia sześć modeli, obraca je na cztery strony, sprawdza gest, widok pleców, wznowienie kamery i zachowanie po błędzie pliku GLB. Etap boczny pomiaru korzysta z syntetycznych punktów i zwężonej maski. Wynik potwierdza działanie logiki, dokładność wymiarów wymaga osobnego badania na stanowisku.
