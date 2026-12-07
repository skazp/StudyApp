# StudyApp

Aplikacja do nauki i rozwiązywania testów (w stylu Quizleta), działająca jako strona na **GitHub Pages**.

- pytania **zamknięte** (jednokrotnego i wielokrotnego wyboru) i **otwarte** (kilka akceptowanych wariantów odpowiedzi),
- tworzenie zestawów w aplikacji albo **import z pliku** `.txt` / `.json` (lub wklejonego tekstu), eksport do obu formatów,
- trzy tryby nauki: **Ucz się** (adaptacyjne rundy), **Fiszki**, **Test** (wynik i omówienie),
- **śledzenie postępów** każdego użytkownika: nowe / w trakcie / opanowane, historia testów,
- konta zakłada tylko **administrator**, rejestracja jest wyłączona,
- zestawy prywatne (każdy użytkownik) i **publiczne** (tylko admin).

---

## Jak to działa i dlaczego jest bezpieczne

GitHub Pages hostuje tylko pliki statyczne (HTML/CSS/JS) i nie ma tam serwera ani bazy danych. Dlatego konta i dane trzyma darmowy **[Supabase](https://supabase.com)** (baza PostgreSQL z logowaniem).

```
Przeglądarka (GitHub Pages)  ──►  Supabase Auth      – logowanie (hasła są tylko tam, zahashowane)
                             ──►  Supabase Database  – zestawy i postępy, chronione przez RLS
                             ──►  Edge Function      – zakładanie/usuwanie kont (tylko admin)
```

- **W repozytorium nie ma żadnych danych dostępowych.** Plik `web/config.js` z adresem projektu i kluczem jest w `.gitignore`. Na GitHub Pages generuje go GitHub Actions z **sekretów repozytorium**.
- Twoje konto admina (login i hasło) istnieje tylko w Supabase. Rolę admina nadajesz poleceniem SQL w panelu Supabase, a nie w kodzie.
- Klucz, który trafia do przeglądarki (*publishable* / *anon*), **z założenia jest publiczny**: każda aplikacja webowa musi go wysłać do przeglądarki. Sam nie daje dostępu do niczego. O tym, kto co może, decyduje baza danych przez **Row Level Security** ([`supabase/schema.sql`](supabase/schema.sql)):
  - niezalogowany nie ma dostępu do żadnych danych,
  - użytkownik widzi tylko swoje zestawy i zestawy publiczne, a zapisuje tylko swoje postępy,
  - zestaw publiczny może utworzyć lub zmienić tylko admin; użytkownik nie może sobie nadać roli,
  - nawet gdyby rejestracja została przypadkiem włączona, nowe konto ma rolę `pending` i nie ma dostępu do niczego.
- Klucz **service_role** (pełne uprawnienia) jest używany tylko wewnątrz Edge Function na serwerach Supabase. Nie ma go w repozytorium ani w przeglądarce. Workflow przerywa publikację, gdyby przez pomyłkę wpisać go jako sekret.
- Strona ma restrykcyjną politykę CSP, biblioteka Supabase jest dołączona lokalnie (bez zewnętrznego CDN), a treści użytkowników są wstawiane wyłącznie jako tekst (ochrona przed XSS).

---

## Instalacja krok po kroku

### 1. Projekt Supabase

1. Załóż darmowe konto na <https://supabase.com> i kliknij **New project** (region np. *Central EU (Frankfurt)*). Zapisz hasło do bazy w bezpiecznym miejscu.
2. Otwórz **SQL Editor → New query**, wklej całą zawartość pliku [`supabase/schema.sql`](supabase/schema.sql) i kliknij **Run**.
3. Wyłącz rejestrację: **Authentication → Sign In / Providers**:
   - wyłącz **Allow new users to sign up**,
   - upewnij się, że **Allow anonymous sign-ins** jest wyłączone,
   - zapisz zmiany.

### 2. Twoje konto administratora

1. **Authentication → Users → Add user → Create new user**.
2. Jako e-mail wpisz `twojlogin@studyapp.local` (np. `szymon@studyapp.local`). Wtedy w aplikacji logujesz się samym loginem `szymon`. Możesz też podać prawdziwy adres e-mail i logować się pełnym adresem.
3. Ustaw **silne hasło** i zaznacz **Auto Confirm User**. Nie używaj opcji „Send invitation”.
4. W **SQL Editor** uruchom poniższe polecenie, wpisując swój e-mail. Nie zapisuj go w repozytorium:

   ```sql
   insert into public.profiles (id, username, role)
   select id, split_part(email, '@', 1), 'admin'
   from auth.users
   where email = 'twojlogin@studyapp.local'
   on conflict (id) do update set role = 'admin';
   ```

### 3. Funkcja do zarządzania kontami (Edge Function)

Dzięki niej admin zakłada konta użytkowników z poziomu aplikacji.

1. W Supabase otwórz **Edge Functions → Deploy a new function → Via Editor**.
2. Nazwa funkcji: **`admin-users`** (dokładnie tak).
3. Usuń przykładowy kod, wklej zawartość pliku [`supabase/functions/admin-users/index.ts`](supabase/functions/admin-users/index.ts) i kliknij **Deploy**.
4. *(Opcjonalnie, zalecane)* W **Edge Functions → Secrets** dodaj `ALLOWED_ORIGINS` = adres Twojej strony, np. `https://twojlogin.github.io`.

> Jeśli przy zakładaniu kont pojawia się błąd 401, wyłącz w ustawieniach funkcji opcję **Verify JWT / Enforce JWT verification**. Funkcja i tak sama sprawdza token oraz rolę admina.

### 4. Dane projektu potrzebne stronie

W **Project Settings** znajdziesz:
- **Project URL** (np. `https://abcdefgh.supabase.co`): zakładka *Data API* lub *General*,
- klucz **Publishable key** (`sb_publishable_...`) w zakładce *API Keys*. W starszych projektach jest to klucz **anon** (*Legacy API keys*).

⚠️ Nigdy nie używaj klucza **secret** / **service_role**.

### 5. Publikacja na GitHub Pages

1. Utwórz repozytorium na GitHubie i wyślij do niego projekt:
   ```powershell
   git remote add origin https://github.com/TWOJ_LOGIN/StudyApp.git
   ```
   ```powershell
   git push -u origin main
   ```
2. W repozytorium wejdź w **Settings → Secrets and variables → Actions → New repository secret** i dodaj dwa sekrety:
   | Nazwa | Wartość |
   |---|---|
   | `SUPABASE_URL` | Project URL z kroku 4 |
   | `SUPABASE_KEY` | Publishable key (lub anon key) z kroku 4 |
3. **Settings → Pages → Build and deployment → Source**: wybierz **GitHub Actions**.
4. **Actions → Deploy to GitHub Pages → Run workflow** (kolejne publikacje uruchamiają się same po każdym `git push` na `main`).
5. Po około minucie strona będzie dostępna pod adresem `https://TWOJ_LOGIN.github.io/StudyApp/`. Adres widać też w Settings → Pages.

> Repozytorium może być publiczne, bo nie zawiera żadnych sekretów. GitHub Pages dla repozytoriów prywatnych wymaga płatnego planu.

### 6. Zakładanie kont użytkownikom

Zaloguj się jako admin → zakładka **Użytkownicy** → wpisz login i hasło (albo kliknij **Generuj**) → **Utwórz konto**. Przekaż te dane użytkownikowi. Tam też zmienisz hasło użytkownika albo usuniesz konto. Każdy użytkownik może zmienić swoje hasło w zakładce ze swoim loginem.

---

## Uruchamianie lokalnie

1. Skopiuj `web/config.example.js` jako `web/config.js` i wpisz dane z kroku 4. Plik jest ignorowany przez git.
2. Uruchom dowolny serwer plików statycznych w folderze `web`, np.:
   ```powershell
   npx serve web
   ```
3. Otwórz adres wyświetlony w terminalu.

---

## Format plików do importu

### `.txt` (najwygodniejszy do pisania ręcznie)

Każda linia zaczyna się od znaku, który określa jej znaczenie:

| Znak | Znaczenie |
|---|---|
| `#` | tytuł zestawu (opcjonalny, na początku pliku) |
| `>` | opis zestawu (opcjonalny) |
| `?` | treść pytania |
| `+` | poprawna odpowiedź (pytanie zamknięte) |
| `-` | błędna odpowiedź (pytanie zamknięte) |
| `=` | poprawna odpowiedź pytania otwartego (może być kilka wariantów) |
| `!` | wyjaśnienie pokazywane po odpowiedzi (opcjonalne) |
| `//` | komentarz |

```text
# Geografia
> Stolice państw

? Stolicą Polski jest:
+ Warszawa
- Kraków
- Gdańsk
! Warszawa jest stolicą od przełomu XVI i XVII wieku.

? Które miasta leżą nad Wisłą?
+ Kraków
+ Warszawa
- Poznań

? Podaj stolicę Francji.
= Paryż
= Paris
```

- Kilka odpowiedzi `+` tworzy pytanie wielokrotnego wyboru.
- Linia bez znaku na początku jest doklejana do poprzedniej, więc pytania mogą mieć wiele linii.
- Przy pytaniach otwartych wielkość liter, nadmiarowe spacje i końcowa kropka nie mają znaczenia. Odpowiedź bez polskich znaków też jest zaliczana. Przy literówce można kliknąć **„Moja odpowiedź była poprawna”**.

### `.json`

Ten sam format, który powstaje po kliknięciu „Eksportuj .json”:

```json
{
  "title": "Geografia",
  "description": "Stolice państw",
  "questions": [
    { "type": "closed", "question": "Stolicą Polski jest:",
      "options": [ { "text": "Warszawa", "correct": true }, { "text": "Kraków", "correct": false } ],
      "explanation": "..." },
    { "type": "open", "question": "Podaj stolicę Francji.", "answers": ["Paryż", "Paris"] }
  ]
}
```

Plik może też zawierać tablicę takich zestawów. Przykłady są w [`web/examples/`](web/examples/).

---

## Śledzenie postępów

- Każde pytanie ma status **Nowe**, **W trakcie** albo **Opanowane**. Pytanie jest opanowane po **2 poprawnych odpowiedziach z rzędu**, a błędna odpowiedź cofa je do „W trakcie”.
- Postęp liczy się we wszystkich trybach. Test zapisuje dodatkowo wynik w historii (ostatnie 30).
- **Ucz się** podaje pytania w rundach po 7. Najpierw idą te, które są najbliżej opanowania, potem nowe, aż opanujesz cały zestaw.
- Postępy są zapisywane w Supabase, więc są dostępne na każdym urządzeniu. Każdy użytkownik ma własne, także w zestawach publicznych.

---

## Struktura projektu

```
web/                      strona publikowana na GitHub Pages
  index.html, css/, js/   aplikacja (czysty JavaScript, bez kroku budowania)
  js/views/               widoki: logowanie, zestawy, edytor, import, tryby nauki, admin
  vendor/supabase.js      biblioteka @supabase/supabase-js (MIT), dołączona lokalnie
  examples/               przykładowe pliki do importu
  config.example.js       wzór konfiguracji (prawdziwy config.js nie trafia do repo)
supabase/
  schema.sql              tabele, uprawnienia i Row Level Security
  functions/admin-users/  Edge Function do zarządzania kontami
.github/workflows/        automatyczna publikacja na GitHub Pages
```

## Najczęstsze problemy

- **„Brak konfiguracji”** na stronie: brakuje sekretów `SUPABASE_URL` / `SUPABASE_KEY` albo workflow nie został uruchomiony ponownie po ich dodaniu.
- **„To konto nie ma dostępu”**: konto nie ma roli. Dla admina uruchom polecenie SQL z kroku 2. Konta użytkowników zakładaj w aplikacji, a nie w panelu Supabase.
- **Panel „Użytkownicy” pokazuje błąd**: funkcja `admin-users` nie jest wdrożona albo ma inną nazwę (patrz krok 3).
- **Zapomniane hasło admina**: zmień je w Supabase w **Authentication → Users → (Twoje konto) → Reset password / Update password**.
- **Własna domena Supabase** (custom domain): dopisz ją do `connect-src` w znaczniku CSP w `web/index.html`.
- Darmowy projekt Supabase jest **wstrzymywany po ok. tygodniu bez aktywności**. Wznowisz go jednym kliknięciem w panelu Supabase.
