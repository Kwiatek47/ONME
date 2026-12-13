# Lustro na stanowisku meczowym

Kibic może najpierw wybrać produkt, porozmawiać ze stylistką albo od razu podejść do lustra. Kamera włącza się po dotknięciu przycisku. Najlepszy kadr obejmuje głowę, ramiona, łokcie i pas. Stopy mogą pozostać poza ekranem. Stań przodem przez dwie sekundy z rękami lekko odsuniętymi od tułowia. Pasek kalibracji pokaże postęp.

**Pauza** zatrzymuje widok i pozwala zmieniać produkty na tej samej klatce. Kamera pozostaje aktywna do resetu, zmiany źródła lub końca sesji. **Dopasuj** otwiera duże lustro z suwakami szerokości i położenia. Ustawienia działają na aktualny widok, również podczas porównania. **Automatycznie** przywraca wyliczone proporcje. Suwaki służą do korekty wyglądu. Wybór rozmiaru do zamówienia odbywa się w katalogu i koszyku.

## Co mierzy skaner

1. [vision.worker.ts](src/vision.worker.ts) uruchamia lokalny MediaPipe Pose Landmarker Full dla kamery i zdjęć. W razie błędu ładowania uruchamia Lite. Dwa osobne wątki obsługują pozę i segmentację. Każdy model analizuje jedną klatkę naraz. Interfejs pozostaje dostępny podczas obliczeń.
2. [scan.ts](src/scan.ts) używa 33 punktów pozy. Wybór osoby uwzględnia szerokość barków, środek kadru i poprzednie położenie. Dla nakładających się sylwetek skaner sprawdza również liczbę i szerokość obszarów twarzy w masce. Przy niejednoznacznym ujęciu wyświetla wskazówkę. Nie tworzy wzorców tożsamości.
3. Drugi model dzieli wycinek na tło, włosy, skórę, twarz, odzież i dodatki. Na pięciu wysokościach między klatką piersiową a dołem koszulki skaner bada po pięć sąsiednich linii. Szuka ciągłego obszaru ubrania na lewo i prawo od osi tułowia. Mediana i ograniczenia względem bioder i ramion zmniejszają wpływ luk, dłoni oraz szerokich rękawów.
4. [garment3d.ts](src/garment3d.ts) renderuje lokalny GLB w Three.js z kamerą perspektywiczną. Kierunek w przestrzeni wyznaczają różnice współrzędnych X i Z barków oraz bioder z `worldLandmarks`. Obrót jest rozwijany przez granicę ±180°. Przy ustawieniu bokiem szerokość tułowia pochodzi z ostatniej wiarygodnej proporcji do długości tułowia. Biodra i klatka mogą skręcać się względem siebie. Łokcie i nadgarstki sterują dwiema kośćmi rękawa na stronę. Niewidoczne bryły szyi, tułowia i przedramion zapisują głębokość. Maska przywraca piksele włosów, skóry i dłoni przed odzieżą.
5. [fitting.ts](src/fitting.ts) odbija kamerę raz i kadruje oba produkty identycznie. Wygładzanie zależy od prędkości. Między pomiarami można krótko przewidzieć ruch z dwóch ostatnich szkieletów. Predykcja wyłącza się przy szybkim obrocie. Maska wygasa po 550 ms albo po zmianie pozy. Przy krótkiej utracie śledzenia aplikacja czeka do 250 ms na odzyskanie pozy. Wykrycie nakładających się sylwetek wstrzymuje nakładkę.
6. Brak segmentacji włącza dopasowanie podstawowe. Brak WebGL 2 lub błąd GLB uruchamia na wprost siatkę 2D z [pose.ts](src/pose.ts). Szalik i nakrycia głowy korzystają z kotwic 2D. Przycisk **Obejrzyj w 3D** pozwala obejrzeć samą odzież z każdej strony. Obrazy, maski i pomiar pozostają w pamięci przeglądarki. Analityka przymierzenia zawiera identyfikator sesji, zdarzenie i identyfikator produktu.

## Kalibracja i materiał

Przy włączonej kamerze zbieramy przynajmniej sześć odczytów i zwykle co najmniej trzy maski w ciągu dwóch sekund. Jeśli w 1,5 s mamy przynajmniej 12 bliskich pozycji na wprost, pięć masek i 90% proporcji w zakresie ±4,5% od mediany, skaner może wcześniej pokazać ubranie. Zmiana pozycji w poziomie jest dopuszczalna przy stabilnych proporcjach. Jeśli maski są niedostępne, pozostaje dopasowanie na podstawie stawów. **Skan 3D → Dopasuj ponownie** rozpoczyna nową kalibrację.

Podczas obrotu zachowujemy medianę proporcji barków do tułowia. W trakcie kalibracji za podstawę przyjmujemy szacunek ze stawów. Nadwyżka szerokości pojedynczego boku powyżej 0,016 rozstawu barków wpływa na model w 26%. To heurystyka dla luźnego T-shirtu. Zmiana odległości od kamery aktualizuje skalę, gdy położenie bioder zgadza się z rozstawem barków. Widoczny kontur na kilku wysokościach steruje środkiem i głębokością eliptycznego przekroju. Klucze kształtu z Blendera `SideDepth` i `YokeLift` dopasowują głębokość tułowia oraz wysokość barków niezależnie od szerokości rękawów. Dodatkowy skan z boku daje informację o stosunku grubości do szerokości klatki w ubraniu.

[outline.ts](src/outline.ts) uczy się kolorów tła, skóry i materiału z odpowiadających sobie klatek i masek. Przy szybkim ruchu sprawdza aktualny obraz, zanim kolejna maska będzie gotowa. Odtworzenie widocznej skóry zależy od odległości od stawów i głębokości przedramienia lub dłoni. Ramię za plecami nie powinno przecinać nadruku. Na krawędziach przy podobnych kolorach skóry, ubrania i tła możliwe są błędy.

[matte.ts](src/matte.ts) sprawdza aktualny kontur również przy niewielkiej zmianie pozy. Tło rozpoznane po kolorze musi być połączone z brzegiem wycinka. Ogranicza to ubytki wewnątrz nadruku. Filtr bilateralny wygładza granicę maski w oparciu o kolory obecnej klatki. Na obszarach ubrania porównujemy lokalną jasność w dwóch skalach. Delikatny cień nakładamy na model 3D z kryciem do 12,5%. Mocne nadruki na oryginalnym ubraniu mogą mimo to zostawić ślad. Cień stopniowo wygasa poniżej 61% długości od barków do bioder. Od 86% zwykły dół noszonego T-shirtu przestaje rzucać dodatkowy cień na przymierzaną koszulkę. Przy kamerze [removal.ts](src/removal.ts) pobiera 76. percentyl jasności z mało nasyconych próbek tła. Wygładzamy zmiany oświetlenia ze stałą czasową 410 ms. Przy zdjęciach pozostaje segmentacja tej konkretnej fotografii. Szczegóły w [mapie kodu](TRACKING.md).

[cloth.ts](src/cloth.ts) symuluje 220 punktów na 11 przekrojach. Górna część jest przypięta do szkieletu, a na dół działają bezwładność, grawitacja, tłumienie, więzy długości i kolizje z przybliżonymi przekrojami ciała. Zmiany położenia interpolujemy na wierzchołki GLB. Rękawami sterują osobne kości i położenie mankietów. To przybliżenie dla pojedynczej kamery RGB. Nie odtwarza pełnej powierzchni ciała, tarcia ani właściwości konkretnych tkanin. Podczas szybkiego wspólnego wznoszenia barków i bioder dodajemy tłumioną reakcję dolnej części siatki. Wielkość ruchu zależy od prędkości i nie przekracza 11,5 cm w układzie modelu. To przybliżony efekt wizualny. Zdjęcia i pauza nie uruchamiają kolejnych kroków symulacji.

## Dobór rozmiaru i obrót

- Wybierz **Skan 3D → Zobacz plecy**. Po trzech kolejnych odczytach tyłem kamera zatrzyma podgląd do wznowienia. Zatrzymanie obrazu pozostawia strumień aktywny. Reset i zakończenie sesji wyłączają strumień.
- **Dobierz rozmiar** korzysta z [sizing.ts](src/sizing.ts). Podaj wzrost bez butów i odsuń się, aż kamera zobaczy stopy oraz czubek głowy. Stań przodem z rękoma odsuniętymi od ciała, potem bokiem z rękami wyciągniętymi przed siebie. Każdy etap wymaga trzech stabilnych pomiarów. Skaner bierze medianę z przekrojów maski ubrania i szacuje obwód elipsy na podstawie dwóch średnic w skali podanego wzrostu.
- Przedziały obwodu ciała pochodzą z [tabeli Nike w R-GOL](https://www.r-gol.com/info/tabele-rozmiarow) i [Nike dla damskich koszulek](https://www.nike.com/size-fit/womens-tops-alpha). Na granicy przedziałów do 1,5 cm mogą pojawić się dwa warianty. Pokazujemy tylko rozmiary obecne w katalogu. Dla koszulki retro i akcesoriów brakuje zweryfikowanej tabeli. Rozmiar wybrany do koszyka zmienia szerokość i długość modelu umownie.

### Wymiary produktu

Formularz **Twoje wymiary** korzysta z [tabeli Nike dla mężczyzn](https://www.nike.com/gb/size-fit/mens-tops-alpha) oraz [tabeli dla kobiet](https://www.nike.com/gb/size-fit/womens-tops-alpha). W razie konfliktu zakresów pierwszeństwo ma klatka lub biust. Tolerancja 1,5 cm dotyczy tylko automatycznego pomiaru. Wpisy ręczne mają pierwszeństwo przed automatycznym oszacowaniem. Płeć i waga nie są wymagane. Wymiary możesz usunąć w formularzu. Reset lustra i koniec sesji czyszczą także pomiar z kamery.

Karty sześciu produktów R-GOL i tabela Nike podają informacje o kroju lub wymiarach ciała. Nie udało się potwierdzić wykrojów fabrycznych. W [sizing.ts](src/sizing.ts) model dla M przyjmuje następujące założenia projektowe w centymetrach.

| Wariant | Szerokość pod pachami na płasko | Długość od barku | Dodany luz w obwodzie |
|---|---:|---:|---:|
| Stadium domowa i wyjazdowa | 55 | 72 | 10 |
| Match | 52,5 | 73 | 5 |
| Stadium damska | 51,5 | 65 | 9 |
| Club | 59 | 71 | 18 |
| Retro | 56 | 71 | 12 |

Szerokość to połowa sumy środka zakresu klatki w tabeli i przyjętego luzu, zaokrąglona do 0,5 cm. Długość zmienia się o 2 cm na stopień rozmiaru. Dla Retro wykorzystano męskie zakresy wyłącznie do symulacji. Wagi wpływu szacunku i prawdziwego pomiaru na dopasowanie wynoszą odpowiednio 0,28 i 0,65. Pozostały wpływ mają dane sylwetki. Założenia wymagają weryfikacji z prawdziwymi ubraniami.

Pomiary z miarki można dodać w [backend/products.json](backend/products.json) do konkretnego produktu, w polu `garmentCm` pod kluczem rozmiaru. Wymagane są liczby `chestFlat` i `length`, opcjonalne `hemFlat` i `shoulders`. Wszystkie wartości podaje się w centymetrach. Uruchom serwer ponownie. Potwierdzone wymiary zastąpią szacunek tylko dla tego rozmiaru.

## Edycja odzieży

W katalogu [atelier/sources](atelier/sources) znajduje się sześć edytowalnych plików Blender 4.3 z materiałami i teksturami. Włącz nakładki w widoku 3D, aby zobaczyć szkielet. [build.py](atelier/build.py) tworzy profilowane przekroje, dekolt, rękawy, szwy, kaptur, troczki, kieszeń i ściągacze odpowiednio do modelu. Po krótkiej symulacji Cloth z przypiętą górą skrypt zapisuje odkształcenie jako klucz kształtu Drape. Pozostałe klucze kształtu sterują klatką, talią, ramionami, dołem, długością i dekoltem. Pliki GLB mają wbudowane obrazy, mapę normalnych splotu i materiały PBR. Koszulki mają 11 436 trójkątów, Match 11 536, bluza 20 068.

Poniższe polecenia w katalogu projektu odtwarzają źródła i GLB, nadpisując edycje ręczne. Przed uruchomieniem zachowaj własne wersje. Możesz dopisać `-- away` po nazwie skryptu Blendera, aby przebudować wyłącznie koszulkę wyjazdową.

```bash
blender -b -t 4 --factory-startup --python-exit-code 1 --python atelier/build.py
npm ci
npm run build
```

## Granice dokładności

Pojedyncza kamera RGB pokazuje kontur osoby **w aktualnym ubraniu**. Na wynik wpływają kąt patrzenia z góry, grubość kurtki, światło, odległość i zasłonięcia. Kształty odtworzono na podstawie zdjęć katalogowych. Brakuje produkcyjnych wykrojów i danych mechanicznych tkanin. Podczas ruchu aplikacja deformuje szkielet i interpoluje przygotowane fałdy. Przy profilu, ruchu rąk lub szybkich obrotach możliwe są przesunięcia i prześwity ubrania. Przy tłumie w tle wybór osoby pozostaje przybliżony. Obwód jest szacunkiem w ubraniu. Przed zakupem sprawdź właściwą tabelę produktu.

## Jakie rozwiązania sprawdzono

| Materiał | Wniosek dla stanowiska |
| --- | --- |
| [Zalando](https://corporate.zalando.com/en/technology/zalando-enhances-its-virtual-fitting-room-enabling-customers-create-3d-avatar-their-body) | Dwa kierunki obserwacji pomagają oddzielić szerokość od głębokości. W kiosku mierzymy kontur w dwóch pozycjach bez przechowywania zdjęć ani tworzenia konta. |
| [eobuwie esize.me](https://modivoplatform.com/eobuwie-pl-udostepnia-esize-me-na-rynkach-zagranicznych) i [CCC](https://modivoplatform.com/klienci-ccc-przymierzaja-wirtualne-buty) | Oglądanie produktu w AR i rekomendację rozmiaru udostępniamy jako osobne działania. Pomiar stopy nie przenosi się wprost na pomiar tułowia. |
| [TailorNet](https://arxiv.org/abs/2003.04583) | Poza, kształt sylwetki i krój wpływają na fałdy ubrania. Nasza implementacja używa szkieletu i kluczy kształtu wygenerowanych w Blenderze. |
| [BlazePose](https://arxiv.org/abs/2006.10204), [Pose Landmarker w przeglądarce](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js), [Image Segmenter](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter) | Punkty stawów opisują ruch. Oddzielny model wieloklasowy umożliwia wyznaczenie konturu i rozróżnienie dłoni od koszulki. |
| [CP-VTON](https://arxiv.org/abs/1807.07688) i [kod transformacji TPS](https://github.com/sergeywong/cp-vton/blob/master/networks.py) | Zachowanie oryginalnej grafiki ma znaczenie dla godła i nadruków. W trybie awaryjnym 2D wykorzystujemy siatkę afiniczną. W 3D stosujemy mapy UV. |
| [HR-VITON](https://arxiv.org/abs/2206.14180) | Dopasowanie odzieży i zasłonięcia trzeba rozpatrywać łącznie. Ta sama maska wpływa na szerokość i na kolejność warstw. |
| [Filtr 1 €](https://gery.casiez.net/1euro/) i [filtry MediaPipe](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/modules/pose_landmark/pose_landmark_filtering.pbtxt) | Zastosowaliśmy własny filtr dolnoprzepustowy o wzmocnieniu zależnym od czasu i prędkości. |
| [Snap Garment Transfer](https://developers.snap.com/lens-studio/4.55.1/references/templates/object/Try-On/garment-transfer) i [Cloth Simulation](https://developers.snap.com/lens-studio/4.55.1/references/templates/object/Try-On/cloth-simulation-try-on) | Zdjęcie produktu wystarcza do wizualizacji górnej części stroju. Symulacja 3D wymaga przygotowania zasobów przestrzennych. |
| [Style.me](https://style.me/virtual-fitting/) i [Google Shopping](https://blog.google/products-and-platforms/products/shopping/ai-virtual-try-on-google-shopping/) | Style.me łączy wymiary, awatary i wykroje. Google w opisanej wersji generuje wygląd na zdjęciach modeli. Dla kibica priorytetami są jego własny ruch na żywo, czytelność godła i lokalne przetwarzanie. |
| [MediaPipePyTorch](https://github.com/zmurez/MediaPipePyTorch/blob/master/blazebase.py), [rekonstrukcja sieci BlazePose](https://github.com/zmurez/MediaPipePyTorch/blob/master/blazepose_landmark.py), [konwersja BlazeFace](https://github.com/hollance/BlazeFace-PyTorch/blob/master/Convert.ipynb), [DepthAI](https://github.com/geaxgx/depthai_blazepose/blob/main/BlazeposeDepthai.py), [ailia](https://github.com/ailia-ai/ailia-models/blob/master/pose_estimation_3d/blazepose-fullbody/blazepose_utils.py) | Publiczne porty i odtworzenia modeli pozwoliły porównać skalowanie, przejście z wycinka do całego obrazu i filtrowanie pozy. Starsze wersje różnią się liczbą punktów. Używamy aktualnego API MediaPipe. |

Przegląd dotyczył opublikowanych opisów i kodu. Nie znaleziono zweryfikowanej otwartej rekonstrukcji komercyjnego lustra. Kod nie uruchamia modeli CP-VTON ani HR-VITON i nie korzysta z prywatnego API konkurencji. Tor generatywny wymagałby osobnych testów opóźnienia, licencji i wierności logotypów oraz decyzji o przekazywaniu zdjęć poza przeglądarkę.

## Odbiór na prawdziwym standzie

- Na Stand PC otwórz Chrome w pionie pod adresem HTTPS z laptopa. Podgląd na poziomym laptopie jest dostępny z parametrem `?kiosk=1`. Dostęp do kamery i mikrofonu sprawdź osobno. Przy pierwszym uruchomieniu poczekaj na załadowanie lokalnych modeli.
- Ustaw światło od przodu. Ustaw punkt stania tak, aby w obrazie z górnej kamery zmieściła się głowa i pas niższej i wyższej osoby. Zaznacz go na podłodze po tej próbie. Czujnik obecności wybudza interfejs. Nie służy do obliczania rozmiaru.
- Wypróbuj jasną i ciemną koszulkę, bluzę, ruch w bok, rękę przed godłem i osobę w tle. Sprawdź porównanie na zatrzymanym obrazie, wznowienie, wyjście z kadru i powrót. Po resecie sprawdź lampkę kamery.
- Przy hałasie stadionu wykonaj rozmowę testową z jednoczesnym podglądem lustra. Jeżeli mikrofon jest zbyt daleko, dostępne są też pytania dotykowe i wpisywanie tekstu. Zweryfikuj rzeczywisty czas reakcji na Stand PC. Testy w chmurze używały Chromium z symulowanym wejściem kamery.

Porównanie kadrów powstało z tych samych wejść przed zmianą i po niej. Materiały testowe pochodzą z [R-GOL](https://www.r-gol.com/koszulka-reprezentacji-polski-nike-2026-domowa-stadium-bialy,p-214290), [Pexels 1043474](https://www.pexels.com/photo/1043474/) i [MediaPipe](https://storage.googleapis.com/mediapipe-assets/pose.jpg). Zdjęcia testowe nie są częścią aplikacji.


## Pomiar wydajności

Po kilku sekundach aktywnego obrazu w Chrome odczytaj w konsoli `document.querySelector(".mirror > canvas").dataset` na głównej stronie kiosku. `mode` powinno dać `3d`. `renderFps` i `poseFps` pokazują częstość aktualizacji obrazu i śledzenia z ostatnich dwóch sekund. Cel na sprzęcie to 24 kl./s obrazu i 12 odczytów pozy na sekundę. Mierz na działającej kamerze także podczas rozmowy i porównania. Sprawdź akcelerację sprzętową Chrome. Przy spadku płynności aplikacja zmniejsza rozdzielczość renderowania i wejścia detektora. Osobno sprawdź rękawy, profil oraz obrót w obie strony. Porównaj propozycję rozmiaru z obwodem zmierzonym taśmą za zgodą uczestnika.

## Porównanie na filmie

Do testu potrzebne są Chromium, FFmpeg, środowisko testowe i własna kopia klipu. W archiwum aplikacji nie ma nagrań, zdjęć użytkownika ani punktów jego sylwetki. Zapisane przez narzędzie testowe klatki i punkty pozostaw na prywatnym urządzeniu. Poniższe polecenia zakładają działający serwer lokalny, poprzednią wersję na drugim porcie i nowy katalog wynikowy przy każdym przebiegu.

```bash
.venv/bin/python tests/clip.py IMG_1163.mov przed --origin https://localhost:3017 --build ../poprzednia
.venv/bin/python tests/clip.py IMG_1163.mov po --origin https://localhost:3000
.venv/bin/python -m pip install opencv-python-headless
.venv/bin/python tests/score_1163.py IMG_1163.mov przed po wynik.csv
TEST_ORIGIN=https://localhost:3000 .venv/bin/python tests/benchmark.py IMG_1163.mov
```

Pierwszy test odtwarza stałą oś czasu 30 kl./s dla obu wersji i czeka na zakończenie pracy modeli. Każda klatka jest podana raz. Stosuje model domowy M. Wynik osadzamy w oryginalnym kadrze kamery odbitym poziomo. Zegar testowy zapewnia identyczne odstępy. Ten przebieg mierzy jakość obrazu. Ostatnie polecenie osobno mierzy częstość rysowania w Chromium przy odtwarzaniu filmu w czasie rzeczywistym po rozgrzaniu modeli.

Skrypt oceny jest przeznaczony tylko dla ciemnej koszulki, jasnego tła i konkretnego oświetlenia w IMG_1163 oraz IMG_1164. W obu wersjach używa tych samych obszarów z obrazu wejściowego. Dla klatek 66–488 sumuje piksele w obrębie każdego obszaru. Bada udział widocznego ciemnego materiału, zmienionych pikseli przedramion i zmienionych pikseli jasnego tła. Progi kolorów, przedziały obrotów i odsunięcie o jeden piksel od krawędzi są zapisane w kodzie. Wynik zależy od oświetlenia i kompresji. Nie daje wymiarów ciała ani procentowej dokładności rozmiaru.

Do pomiaru w centymetrach potrzebna jest druga próba na tej samej osobie, w fizycznej koszulce tego samego modelu i rozmiaru. Użyj stałej kamery, tych samych odległości, póz i znacznika o znanej długości w płaszczyźnie tułowia. Porównaj przód, profil i tył, mierząc różnicę położeń barków, obu mankietów i dołu w pikselach. Pomnóż różnice przez długość znacznika w centymetrach podzieloną przez jego długość w pikselach. Oddzielnie zapisz odchylenia dla każdego punktu i ujęcia. Przesunięcie w głąb kadru zmienia skalę.


### Drugi klip i pomiar kontrolny

`tests/score_1163.py` przyjmuje dodatkowe `--reference katalog`, aby użyć stałych granic obszarów wyznaczonych z punktów z wybranego przebiegu. Bez tego parametru punkty pochodzą z pierwszego porównywanego przebiegu. Zachowaj katalog odniesienia do kolejnych porównań. Ostatnie trzy kolumny CSV dotyczą ciemnych obszarów o różnicy między najsilniejszym a najsłabszym kanałem koloru najwyżej 20/255. To dodatkowa kontrola wpływu skóry w cieniu.

IMG_1164 trwa 275 klatek. Użyj poniższych poleceń do porównania startu i dopasowania. Zmień ścieżki oraz porty na właściwe dla uruchomionych wersji. Druga para przebiegów powtarza pierwszą klatkę 30 razy przed startem i pomija powtórki w wynikach. Pozwala to odróżnić błąd kalibracji od błędu wyglądu koszulki. W obu wypadkach od klatki 50 oceniamy identyczne obszary wyznaczone przez przebieg bez powtórek.

```bash
.venv/bin/python tests/clip.py IMG_1164.mov start1 --origin https://localhost:3017 --build ../poprzednia
.venv/bin/python tests/clip.py IMG_1164.mov start2 --origin https://localhost:3000
.venv/bin/python tests/score_1163.py IMG_1164.mov start1 start2 start.csv --clip 1164
.venv/bin/python tests/clip.py IMG_1164.mov ubranie1 --origin https://localhost:3017 --build ../poprzednia --lead-in 30
.venv/bin/python tests/clip.py IMG_1164.mov ubranie2 --origin https://localhost:3000 --lead-in 30
.venv/bin/python tests/score_1163.py IMG_1164.mov ubranie1 ubranie2 test.csv --clip 1164 --reference start1
```

Dla pomiaru godła i dolnego brzegu pobierz oryginalne fotografie z R-GOL, [przód](https://gfx.r-gol.com/media/res/products/290/214290/io8507-100_9.webp) oraz [tył](https://gfx.r-gol.com/media/res/products/290/214290/io8507-100_10.webp). Uruchom przy działającym serwerze poniższe polecenie. Skrypt porównuje warstwę renderowanego modelu przed maskowaniem z oryginałem w siedmiu przekrojach. Sprawdza sumy kontrolne wejść. Zdjęcia posłużyły do ustawienia tekstury i nie stanowią niezależnego pomiaru rozmiaru.

```bash
.venv/bin/python tests/reference_stadium.py io8507-100_9.webp io8507-100_10.webp wynik-stadium --origin https://localhost:3000
```

### Porównanie modeli pozy

Ustaw zmienną środowiskową `POSE_TASK` na ścieżkę do lokalnego pliku Pose Landmarker. Tylko przeglądarka uruchomiona przez skrypty testowe pobierze wskazany plik zamiast domyślnego Full. Wykonaj osobne przebiegi `tests/clip.py` i `tests/benchmark.py` dla każdego modelu. Zachowaj stały katalog odniesienia w `tests/score_1163.py`. Do testu Lite użyj `public/vision/pose.task`. Plik [Heavy float16 v1](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task) ma SHA-256 `64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b`. Nie jest potrzebny do działania aplikacji i nie wchodzi w skład archiwum.
