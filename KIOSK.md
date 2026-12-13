# ONME · tryb stadionowy

Na ekranie pionowym otwórz stronę główną w Chrome i przejdź w pełny ekran. Na laptopie dopisz do adresu `?kiosk=1`, aby wyświetlić wariant 9:16. Kliknięcie produktu na stronie startowej zachowuje go do końca formularza. Zamiast tego możesz wejść przez „Wybierz produkt” lub „Porozmawiaj ze stylistką”.

Wybierz zwykły rozmiar i ulubiony krój. Opcjonalnie wpisz wagę. Możesz przejść dalej bez podawania danych. „Pokaż dodatkowe dane” rozwija wzrost i płeć. Czerwona obwódka wskazuje miejsce wpisywania cyfr. Strzałka na klawiaturze przełącza między wzrostem i wagą. Ponowne dotknięcie wybranej opcji usuwa wybór.

- Wzrost przechodzi do kalibracji. Waga jest opcjonalna i nie zmienia siatki ubrania.
- Wybór „Kobieta” daje pierwszeństwo damskiemu modelowi, gdy jest dostępny we wskazanym rozmiarze i kibic nie wskazał wcześniej produktu.
- Rozmiar T-shirtu jest punktem wyjścia przy wyborze produktów. Krój trafia do preferencji stylistki. Rysunki są poglądowe. Zalecenie z tabeli wymaga obwodu klatki lub talii w sekcji „Dobierz rozmiar” → „Znam swoje obwody”.
- Przy uruchomieniu przymiarki z kolekcji obraz na standzie zajmuje około 74% wysokości ekranu. Podczas rozmowy panel pozostaje widoczny. Dotknij „Powiększ widok”, aby zwinąć panel. Dotknięcie paska produktu otwiera ponownie kolekcję.
- Aby zakończyć, wybierz „Zakończ” i potwierdź. Reset widoku wyłącza obraz i czyści wymiary skanu. Zakończenie sesji czyści cały lokalny profil.

## Kontrola przed meczem

Sprawdź na urządzeniu uprawnienia kamery i mikrofonu, czytelność pod światło, odsłuch pośród hałasu i kod QR na osobnym telefonie. Zrób dwie kolejne przymiarki i sprawdź, czy kolejna osoba widzi pusty profil oraz zestaw. Zakup jest demonstracyjny.

W źródłach lokalnych po zainstalowaniu zależności testowych i Chromium uruchom `TEST_ORIGIN=http://localhost:3000 python tests/quick_fit.py` dla testowej instancji HTTP. Długotrwały test na izolowanej instancji z limitem bezczynności 180 sekund uruchomisz przez `python tests/soak.py --origin http://localhost:3000 --hours 3`. Przerywa się po zakończeniu pełnej sesji i może przekroczyć zadany czas o jeden cykl. Test stosuje dane syntetyczne. Nie uruchamiaj testów na kiosku z klientami.

## Testowanie V4

Adres `/?kiosk=1&fps=60` prosi kamerę o 60 klatek/s. Sprawdź rzeczywiste wartości na stanowisku. W trybie profilowania odczytaj metryki canvas w narzędziach deweloperskich. `videoFps` mierzy dostarczanie obrazu, `renderFps` rysowanie, `poseFps` i `maskFps` pracę modeli, a `drawMs` czas rysowania w ms. Wartości te nie mierzą opóźnienia od ruchu do wyświetlenia.

Do porównań zbuduj oba klienty przez `npm run build` w oddzielnych katalogach. Użyj środowiska Python z Playwright, Chromium, NumPy i OpenCV oraz systemowego FFmpeg. Z katalogu aplikacji V4 uruchom kolejno poniższe polecenia, podając ścieżki do archiwum i katalogu V3. Katalog wyników powinien być nowy dla każdej pary wersji.

```sh
python tests/bench_run.py KITMIRROR-Bench.zip wyniki v3 --build ../kitmirror-v3
python tests/bench_run.py KITMIRROR-Bench.zip wyniki v4
python tests/bench_score.py wyniki/KITMIRROR-bench wyniki/v3 wyniki/v4 wyniki/raport
python tests/bench_light.py wyniki v4
python tests/bench_details.py wyniki v4
```

W plikach CSV litera a oznacza V3, a b oznacza V4. Test odtwarza każdą klatkę i czeka na wynik analizy. Prędkość filmu wynikowego nie jest pomiarem wydajności. Użyj `TEST_ORIGIN='http://localhost:3000/?fps=60' CAMERA_FPS=60 MEASURE_SECONDS=15 PROFILE=1 python tests/benchmark.py sylwetka.webp` na testowym serwerze do sprawdzenia strumienia syntetycznego. Test sprzętowy wykonaj osobno z prawdziwą kamerą.

W dzienniku testu `poseToPaint` oznacza czas od wysłania zadania do modelu pozy do końca pierwszego rysowania po odpowiedzi. Nie obejmuje czasu ekspozycji kamery ani wyświetlania na ekranie. Aby nagrać płótno przymiarki, dodaj zmienną `RECORD_WEBM=proba.webm` i wskaż plik MOV z 30 kl./s zamiast zdjęcia. Rejestracja obciąża komputer, dlatego do pomiaru wydajności wyłącz nagrywanie.

W teście `bench_score.py` powtórz ocenę z osobnym katalogiem wyjściowym i opcją `--relative-cloth --ids 02_dim`, żeby sprawdzić wpływ przyciemnienia na progi wykrywania prześwitów. Wskaźniki barwy nie zastępują ręcznego oznaczenia granicy ubrania.

Po wybraniu „Znam swoje obwody” po wpisaniu obwodu klatki lub biustu porównasz do trzech dostępnych rozmiarów. Różnica w cm to podwojona szerokość ubrania na płasko pod pachami pomniejszona o podany obwód. Symbol ≈ oznacza, że dany rozmiar nie ma zweryfikowanego wymiaru produktu i aplikacja użyła przybliżenia. Liczby nie uwzględniają rozciągania tkaniny.

W poprawce ruchu pionowego kalibracja przeżywa szybki skok, jeśli wiarygodne punkty obu barków i bioder przesuwają się wspólnie, a skala ciała pozostaje zbliżona. Test z nagraniem raportuje przejścia między trybem 3D i samym obrazem kamery w trakcie odtwarzania. Liczba próbek stanu wyświetlania nie oznacza liczby różnych klatek.

## Diagnostyka V4.1

`/?kiosk=1&msaa=1` włącza prośbę o wielopróbkowanie WebGL w podglądzie na żywo. Liczbę próbek wybiera przeglądarka. W trybie programowym wielopróbkowanie może silnie obniżyć płynność. Na standzie najpierw sprawdź wersję domyślną.

```sh
python tests/clip.py --layers --stride 2 --origin http://localhost:3000 IMG_1163.mov warstwy
python tests/layer_score.py poprzednie_warstwy warstwy porownanie.csv
```

Pierwszy test zapisuje lokalnie prywatne obrazy z kamery, surową zieloną bryłę, materiał z testem głębokości i gotową przymiarkę jako PNG. Wszystkie warstwy wykorzystują tę samą pozę i stan symulacji. Stride 2 przetwarza co drugą klatkę źródła 30 kl./s. Nie umieszczaj wyników w katalogu publicznym kiosku. Drugi test wymaga dwóch przebiegów z tym samym ujęciem IMG_1163, z numeracją od zera. Wykorzystuje kolor ściany i ciemnego T-shirtu z tego nagrania. Dla innych warunków trzeba dobrać nowe maski oceny.

## Przymiarka zestawu V5

Dodaj koszulkę lub bluzę, wybierz „Wróć do kolekcji”, dodaj szalik i czapkę, a w koszyku wybierz „Przymierz zestaw”. Widać jedną warstwę wierzchnią, jeden szalik i jedno nakrycie głowy. Kamera powinna obejmować czubek głowy, oba nadgarstki i biodra. Po kalibracji wykonaj powolny obrót. Na zdjęciu szalik układa się w spoczynku. Kamera uruchamia symulację obu końców. Bez WebGL 2 dostępne jest uproszczone nakrycie głowy od przodu.

Modele akcesoriów i fragmenty napisu na szaliku są rekonstrukcją poglądową. Symulacja korzysta z uproszczonego przekroju tułowia. Dopasowanie nie potwierdza rozmiaru ani obwodu głowy. Luźna odzież, odstające włosy, zasłonięcie twarzy i szybkie obroty mogą powodować błędy.

Do testu w Chromium użyj polecenia `python tests/outfit.py ZDJĘCIE KATALOG_WYNIKÓW` z istniejącym katalogiem i ustawionym TEST_ORIGIN. Test używa pełnej sylwetki, sprawdza dziewięć produktów i podgląd zestawu. W odtwarzaniu sekwencji `tests/clip.py` można użyć `--items home,scarf,cap` lub `--items club,bucket`. Opcja `--stride 2` przetwarza co drugą klatkę źródła 30 FPS. Czas obliczeń offline nie mierzy płynności kiosku.

## Zdjęcie kibica przez QR

Po wykryciu sylwetki dotknij „Zrób zdjęcie”. Masz trzy sekundy na pozę. Przy zatrzymanym kadrze lub wczytanym zdjęciu użyj „Zdjęcie QR”. Podgląd zawiera samą przymiarkę, bez cen i przycisków. Aby powtórzyć ujęcie, dotknij „Wróć do lustra”.

„Pokaż kod QR” przesyła pojedynczy JPEG na serwer. Każdy, kto widzi kod, może zeskanować go aparatem. Na telefonie otwórz link i wybierz „Pobierz zdjęcie”. Po pobraniu dotknij „Gotowe, zamknij kod” na stanowisku. Link działa do zamknięcia kodu, zakończenia sesji lub upływu 120 sekund od utworzenia. Otwarte lub zapisane na telefonie zdjęcie pozostaje na telefonie. Kod zakupu jest niezależny.

- W adresie PUBLIC_APP_URL podaj zaufany adres HTTPS osiągalny z telefonu. Przy pracy lokalnej potrzebna jest wspólna sieć z dostępem do serwera i poprawny certyfikat. Prywatny podgląd w chmurze wymaga uprawnień właściciela także na telefonie.
- Zdjęcie przechodzi przez serwer. Serwer odczytuje piksele, usuwa metadane i szyfruje JPEG algorytmem AES-GCM. Klucz znajduje się we fragmencie linku po znaku #. Telefon przekazuje go w treści żądania. Nie rejestruj treści żądań ani odpowiedzi w serwerze pośredniczącym.
- Lokalnie serwer używa pamięci RAM pojedynczego procesu. Po restarcie kody zdjęć przestają działać. Limit wynosi 24 zdjęcia i 32 MB łącznie. Na Vercel wymagany jest prywatny Blob. Przy zamknięciu kiosku aplikacja wysyła żądanie usunięcia. Po awarii lub utracie sieci zaszyfrowany plik może pozostać w Blob do następnego sprzątania przy kolejnym przesłaniu. Niezależnie od sprzątania serwer odrzuca wygasłe kody.
- Przed meczem sprawdź na docelowym telefonie dostęp do adresu /photo i wykonaj próbę ze zdjęciem testowym. W środowisku testowym uruchom `TEST_ORIGIN=http://localhost:3000 python tests/photo_qr.py zdjęcie.webp`. Skrypt symuluje kamerę, odczytuje QR z ekranu, otwiera ścieżkę pod adresem testowym, porównuje pobrany JPEG i sprawdza zamknięcie kodu.

## Ola w ElevenLabs

Na stanowisku wybierz **Porozmawiaj ze stylistką**, przejdź przez krótki formularz i dotknij **Mów**. Dopiero wtedy przeglądarka poprosi o mikrofon. Kamera wymaga osobnego dotknięcia. Wypróbuj kolejno „Pokaż wyjazdową w L”, „Zmień na XL”, „Dołóż szalik”, „Porównaj domową z wyjazdową”. Możesz przerwać Oli. W hałasie podczas rozmowy działają też klawiatura i szybkie pytania. Po rozłączeniu wpisane pytania obsługuje doradca katalogowy.

Ola może dodać rzeczy do koszyka, otworzyć koszyk lub uruchomić zdjęcie. Otwarcie koszyka albo zdjęcia kończy nasłuch. Udostępnienie JPEG przez QR i zakup demonstracyjny wymagają oddzielnych działań na ekranie. Przejście do kolekcji, wyciszenie, ukrycie karty i koniec sesji także wyłączają rozmowę. **Rozłącz** pozostawia bieżący wybór. Przed kolejnym kibicem naciśnij **Zakończ** i potwierdź wyczyszczenie sesji.

### Uruchomienie na laptopie

W katalogu z plikiem start.py uzupełnij lokalny plik .env. Jeśli masz już konfigurację, dopisz tylko brakujące pola. Podaj identyfikator swojego agenta i klucz z jego przestrzeni roboczej. W działającej aplikacji wystarczy dostęp do pobierania podpisanego połączenia z agentem. Unikaj pełnych uprawnień klucza na stanowisku.

```dotenv
ELEVENLABS_API_KEY=
ELEVENLABS_AGENT_ID=
```

Uruchom lub uruchom ponownie aplikację poleceniem `python3 start.py` albo `py -3 start.py` na Windows. W trybie ElevenLabs nie musisz instalować lokalnych modeli głosu. Użyj Chrome z HTTPS albo localhost. Głos wymaga internetu i dostępu do api.elevenlabs.io przez HTTPS oraz WSS.

Skrypt `.venv/bin/python -m backend.setup_eleven` znajduje agenta po nazwie lub tworzy go na nowym koncie i zapisuje jego ID w pliku .env. Dla nowego konta pozostaw ID puste. Skrypt wymaga dodatkowych praw do agentów. Po edycji katalogu możesz ponownie zsynchronizować instrukcje, głos, narzędzia, limity i prywatność poleceniem `.venv/bin/python -m backend.setup_eleven --update`. Nadpisze to ręczne zmiany ustawień Oli. Na Windows użyj interpretera z katalogu .venv pod Scripts.

### Wersja Vercel

W swoim projekcie Vercel w sekcji Settings → Environment Variables ustaw powyższe dwa pola dla Production i silny, stały ADMIN_PIN. Wartości przechowuj po stronie serwera. Klucz oraz PIN oznacz jako Sensitive. Nie używaj prefiksów VITE_ ani NEXT_PUBLIC_. Zbuduj katalog deploy zgodnie z README i wdróż z niego aplikację. Konfiguracja głosu jest niezależna od prywatnego Blob potrzebnego do koszyka, zdjęć i statystyk.

Rozmowa jest dostępna na każdej przeglądarce bez logowania lub aktywacji. Otwórz stronę główną, wybierz **Porozmawiaj ze stylistką**, przejdź przez formularz i dotknij **Mów**. Panel statystyk **/admin** nadal wymaga PIN-u. Każda rozmowa może zużywać kredyty. Limit czasu dotyczy jednej rozmowy, a dostęp do mikrofonu kontroluje przeglądarka.

### Prywatność, limity i próba dźwięku

- Klucz API pozostaje na serwerze. Po dotknięciu **Mów** przeglądarka otrzymuje krótkotrwały podpisany adres i przekazuje dźwięk bezpośrednio do ElevenLabs. Agent otrzymuje też wiadomości w trakcie rozmowy, preferencje stroju, identyfikatory produktów w lustrze i koszyku oraz rozmiary. Aplikacja nie dołącza obrazu, wagi, płci ani wzrostu z formularza. Informacje wypowiedziane lub wpisane podczas połączenia trafiają do usługi.
- Szablon w backend/setup_eleven.py ma wyłączone nagrywanie głosu, retencję ustawioną na 0 dni i zaznaczone usuwanie transkrypcji i dźwięku. Usuwanie może być asynchroniczne. To ustawienie nie gwarantuje trybu Zero Retention Mode. Poinformuj kibiców o usłudze głosowej przed rozpoczęciem rozmowy. Statystyki ONME zapisują zdarzenia i identyfikator sesji bez treści rozmów.
- Domyślny szablon korzysta z polskiej transkrypcji ElevenLabs, głosu Matilda i modelu Gemini 2.5 Flash udostępnianego w ElevenLabs Agents. Nie potrzebujesz konta OpenAI. Przyjęte limity demonstracyjne to 1 rozmowa naraz, maksymalnie 180 sekund, 25 sekund ciszy i 100 rozmów dziennie. Zmiany wprowadź w panelu agenta. Sprawdź kredyty przed meczem. Limity rozmów nie stanowią limitu kwoty na rachunku.
- Ustaw mikrofon kierunkowy z dala od głośnika. Sprawdź z rzeczywistej odległości kibica w ciszy i przy nagłośnieniu, czy Ola rozumie „domowa”, „wyjazdowa”, „L” i „XL”, nie odpowiada na własny głos i milknie po przerwaniu. Włączono wykrywanie głosów tła. Osobna funkcja wykrywania głośnego otoczenia była niedostępna na koncie w chwili konfiguracji.
- Techniczny test bez zużywania kredytów wykonasz w wersji lokalnej poleceniem `TEST_ORIGIN=https://localhost:3000 .venv/bin/python tests/eleven.py`. Jako dodatkowy argument możesz podać lokalną ścieżkę do zdjęcia sylwetki, aby sprawdzić również podgląd zdjęcia. Test podstawia mikrofon i komunikaty usługi, używa prawdziwego SDK i sprawdza zamknięcie ścieżek audio.
