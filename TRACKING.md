# ONME · Kod przymiarki

Zacznij od [src/fitting.ts](src/fitting.ts). Wiersze 182–363 składają obraz w lustrze, a od wiersza 460 zaczyna się analiza klatki. Funkcja `fitting()` dostaje obraz z kamery lub zdjęcie, płótno wynikowe i bieżące ustawienia z [Mirror.tsx](src/Mirror.tsx#L270). Zwraca funkcję zwalniającą zasoby.

## Śledzenie jednej klatki

| Gdzie w kodzie | Co sprawdzić |
|---|---|
| [vision.worker.ts](src/vision.worker.ts) | Dwa lokalne modele MediaPipe. Pose Landmarker Full zwraca punkty obrazu i przestrzenne. Image Segmenter zwraca maskę klas. Lite służy jako wariant awaryjny. |
| [scan.ts od wiersza 116](src/scan.ts#L116) | `locate()` odbija obraz, filtruje pozycję i głębokość oraz wyznacza kąt z barków i bioder. `forecast()` ogranicza czas i amplitudę przewidywania ruchu. |
| [scan.ts od wiersza 553](src/scan.ts#L553) | `bodyWidths()` ogranicza wpływ zbyt szerokiej odzieży. `makeCalibration()` ustala proporcje na wprost. `contourFit()` wylicza grubość, przesunięcie środka i wysokość barków. |
| [sizing.ts](src/sizing.ts#L58) | `garmentDimensions()` wybiera rzeczywiste lub przybliżone wymiary wyrobu. `tailoredShape()` łączy je z opcjonalnymi pomiarami osoby. |
| [garment3d.ts od wiersza 208](src/garment3d.ts#L208) | Kamera perspektywiczna, osie tułowia, skręt bioder, kości rękawów, bryły zapisujące głębokość i model GLB w Three.js. |
| [atelier/build.py](atelier/build.py#L345) | Geometria rękawa i wagi przejścia między klatką piersiową a ramieniem. Od wiersza 513 klucze kształtu z Blendera. [cloth.ts](src/cloth.ts) steruje bezwładnością i kolizjami. |
| [outline.ts](src/outline.ts) i [matte.ts](src/matte.ts) | Połączenie poprzedniej segmentacji z obecnym obrazem. `snapArm()` przesuwa granicę do silniejszej krawędzi. `refineBoundary()` wygładza maskę na podstawie RGB. `foldShade()` przenosi delikatne cienie. |
| [scan.ts od wiersza 735](src/scan.ts#L735) i [pose.ts od wiersza 324](src/pose.ts#L324) | `armCover()` decyduje osobno o głębokości przedramienia i palców. `foreground()` odtwarza zasłaniające fragmenty. `fabricEdges()` wypełnia bliskie prześwity i ogranicza rozciągnięcie czerwonego nadruku z białej koszulki. |

## Zmiany po obu nagraniach

- [Kalibracja](src/scan.ts#L562) może zakończyć się po 1,5 s przy przynajmniej 12 odczytach pozy i pięciu maskach. Co najmniej 90% proporcji barków do tułowia musi się mieścić w granicach 4,5% mediany. W pozostałych przypadkach obowiązuje zwykła procedura.
- [Usuwanie widocznych brzegów](src/removal.ts) uzupełnia brakujące obszary materiału według zgodności koloru z sąsiadem oraz punktem początkowym. Przy boku dolnej części koszulki można pobrać kolor jednolitego tła. [Łączenie warstw](src/pose.ts#L462) kontroluje zasięg według bioder, łokci i dolnej krawędzi modelu. Ręce, włosy i niepewne obszary mogą ograniczyć uzupełnianie.
- [Maska](src/matte.ts#L353) sprawdza poprzednie oznaczenia skóry na nowej klatce. Funkcja `wristBand()` w [removal.ts](src/removal.ts) szuka ciemnej opaski pomiędzy dwoma fragmentami widocznej skóry wzdłuż nadgarstka. Warstwę ręki przywraca [foreground()](src/pose.ts#L324).
- [Długość](src/sizing.ts#L319) zależy od proporcji z kalibracji, rozmiaru produktu i perspektywy. [Ruch przy skoku](src/cloth.ts#L149) wykorzystuje wspólny ruch barków i bioder w pionie. [Oświetlenie](src/garment3d.ts) korzysta z pomiaru neutralnych obszarów tła. Cień poniżej pasa wygasa, żeby nie kopiować granicy między koszulką a spodniami.
- [Mapowanie nadruku](atelier/build.py#L214) zmienia pozycję i skalę godła oraz znaku producenta na piersi domowej koszulki. Próbki z okolicy pachy zdjęcia katalogowego zastępuje fragment dzianiny. Tylny panel ma oddzielną teksturę z małym znakiem pod kołnierzem.

## Diagnoza konkretnej klatki

- Przy obrocie porównaj `span`, `projected`, `yaw`, `depthScale` i `centerOffset`. Rozstaw barków na ekranie może być bliski zeru, choć szerokość zapamiętana z kalibracji pozostaje stała.
- Przy ręce sprawdź kolejno `semantic.mask`, `contour` i wynik `foreground()`. Klasa 2 oznacza skórę, 4 ubranie, 6 potwierdzone tło połączone z brzegiem kadru. Zerowy wynik samej analizy koloru oznacza brak pewności.
- Dla godła porównaj wynik `studio.render()` przed `fabricEdges()` i po nim. Sprawdź widoczność panelu przedniego w profilu, kolejność głębokości względem rękawa i współrzędne UV w `bodyuv()`. 11,95 s wypada pomiędzy klatkami 358 i 359 przy numeracji od zera.
- Proporcje tułowia pozostają przybliżeniem. Dopasowanie krawędzi do widocznego materiału może lokalnie powiększyć podgląd mimo stabilnych parametrów modelu. Kolor i fałdy noszonego ubrania wpływają na wynik.

## Uruchomienie

Instrukcje uruchomienia projektu znajdziesz w [README](README.md). Polecenie `node --experimental-strip-types --test tests/geometry.mjs` uruchamia testy obliczeń bez kamery w Node.js 22.6 lub nowszym. Instrukcja odtworzenia porównania w [FITTING.md](FITTING.md#porównanie-na-filmie). Nagrania i punkty użytkownika pozostają poza paczkami kodu.
