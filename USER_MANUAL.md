# User Manual — Grumpy's Rusty Platform for VS Code

Version 0.19.53 · Extension ID `grumpy.grumpy-rusty-platform`

This manual covers every feature of the extension. For the AI assist in depth, see also `AI_ASSIST.md`.

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Installation](#2-installation)
3. [First Steps](#3-first-steps)
4. [Sidebar Views](#4-sidebar-views)
5. [Command Palette](#5-command-palette)
6. [Creating a Project](#6-creating-a-project)
7. [Building](#7-building)
8. [Flashing](#8-flashing)
9. [Debugging & Monitoring](#9-debugging--monitoring)
10. [WYSIWYG Designer](#10-wysiwyg-designer)
11. [Clock & Time Sync](#11-clock--time-sync)
12. [SD Card (CYD)](#12-sd-card-cyd)
13. [Wi-Fi Credentials](#13-wi-fi-credentials)
14. [Toolchain Management](#14-toolchain-management)
15. [Crates.io Library Manager](#15-cratesio-library-manager)
16. [AI Assist](#16-ai-assist)
17. [Packaging & Backup](#17-packaging--backup)
18. [Settings Reference](#18-settings-reference)
19. [Troubleshooting](#19-troubleshooting)

---

## 1. Introduction

Grumpy's Rusty Platform brings PlatformIO-style embedded development to VS Code for **Raspberry Pi Pico** (RP2040/RP2350) and **ESP32** (ESP32, ESP32-S3) boards in **Rust**, using **Embassy**, **esp-hal**, **probe-rs** and **espflash**.

Supported targets:
- RP2040 / RP2350 — Pico, Pico 2, Pico W, Pico 2 W
- ESP32 / ESP32-S3 — Sunton CYD, LilyGo T-QT, ESP32-DevKitC V4 (with display modules), ESP32-035

Key capabilities: project wizard, toolchain installer, build/flash/debug, serial monitor, WYSIWYG UI designer, clock/time sync, SD card, Wi-Fi credentials, crates.io library manager, local AI assist, `.deb` packaging, project backup.

---

## 2. Installation

Not yet on the Marketplace. Install the `.vsix` from the [latest release](https://github.com/OomNiel/grumpy-rusty-platform/releases/latest), or build it from source:

```bash
git clone https://github.com/OomNiel/grumpy-rusty-platform.git
cd grumpy-rusty-platform
npm install && npm run compile
npx vsce package
code --install-extension grumpy-rusty-platform-0.19.53.vsix
```

Requirements: VS Code ≥ 1.90.0, Rust toolchain (installed via the extension if missing), Node.js for building.

---

## 3. First Steps

1. Open the **Rusty Platform** activity bar icon.
2. Run **Rusty Platform: New Project…** (or the `+` in the Boards/Project view).
3. Pick a board and template; the extension scaffolds a Rust project.
4. Run **Rusty Platform: Check Toolchain** to verify dependencies.
5. Build with **Rusty Platform: Build**, then **Flash**.

---

## 4. Sidebar Views

The activity bar container **Rusty Platform** holds four views:

### 4.1 Controls
Quick actions for the active project: build, flash, debug, monitor, clean, refresh.

### 4.2 Boards
Board catalog and project templates. Create new projects; refresh to re-scan.

### 4.3 Project
The active project's metadata: dependencies, features, designer entry. Add/reveal dependencies; open the designer when a designer project is detected.

### 4.4 AI Assist (webview)
The local AI assistant panel. Two modes: **Full Assist** (ask in your own words) and **Rust Assist** (watches the active `.rs` file — or a `.cpp`/`.ino` one in a C++ project — for `//~ keyword` lines and posts worked examples). Conversations are kept per project. The prompt carries the **selected lines** (or the file you are looking at), the **Problems pane** and the **Debug Console**; **Console only** sends just the console. **Enter** sends, **Shift+Enter** starts a new line, **Abort** stops the answer, and the log follows the newest row until you scroll up. See §16 and `AI_ASSIST.md`.

---

## 5. Command Palette

All commands are under the **Rusty Platform** and **Rusty AI** categories. Highlights:

| Command | Purpose |
|---|---|
| New Project… | Scaffold a project |
| Build / Build for Debug / Build for Release | Compile |
| Flash / Flash with Debug Profile / Flash with Release Profile | Flash firmware |
| Flash over USB (BOOTSEL)… | UF2 over USB |
| Debug / Stop Debugging | SWD debug via probe-rs |
| Check Debug Configuration | Validate launch config |
| Set/Clear Wi-Fi Credentials | Manage Wi-Fi |
| Monitor (defmt) | RTT/serial monitor |
| Clean | cargo clean |
| Check/Install Toolchain | Manage Rust/targets/probe-rs |
| Install ESP Toolchain | espup + espflash |
| Install USB Permissions (udev) | udev rules |
| Add Cargo to PATH | Fix PATH |
| Update Debug Probe Firmware | Probe firmware |
| Open Designer | WYSIWYG designer |
| Import a Font… | Import fonts |
| Add/Show Dependency | crates.io manager |
| Show Connected Probes | List probes |
| Refresh | Refresh views |
| Publish/Install .deb | Packaging |
| Back Up Project | Zip backup |

**Rusty AI** commands — see §17 and `AI_ASSIST.md`.

Keyboard shortcuts (Rust files):
- `Ctrl+Alt+Enter` / `Cmd+Alt+Enter` — send the ✎ AI block
- `Ctrl+Alt+Escape` / `Cmd+Alt+Escape` — discard the ✎ AI block

---

## 6. Creating a Project

Run **New Project…**. Choose board family:
- **RP2040/RP2350**: Pico, Pico 2, Pico W, Pico 2 W. Templates: blinky, sensors, etc.
- **ESP32 family**: Sunton CYD, LilyGo T-QT, DevKitC V4 (ST7789 / ILI9341-with-touch / 4" ST7796-with-touch module), ESP32-035.

The first step of the wizard also asks for the **language**: **Rust** (Embassy) or **C++** (an Arduino sketch built with `arduino-cli`). Everything after it follows that answer — see *6a. C++ projects* below for what is different.

For boards supporting multiple display modules, you are asked which module is wired; the answer is recorded in `Cargo.toml`. The T-QT's GC9A01 panel revisions get special handling (inverted colors, BGR order, RAM offset). ESP32-035 is design-first (goes straight to designer). DevKitC V4 offers only designer and BLE peripheral.

Generated code uses `setup()` + `main()` loops, separating board config and headers.

---

## 6a. C++ projects

A project created with the **C++** language is an Arduino sketch, not a crate. The wizard writes the folder, the `.ino` and `sketch.yaml` (which records the board, so `arduino-cli compile` in that folder needs no arguments), and from then on:

| | Rust project | C++ project |
|---|---|---|
| Screen | `src/ui.rs` is generated, `src/ui_handlers.rs` is yours | `src/ui.cpp` + `src/ui.h` are generated, `src/ui_handlers.cpp` is yours |
| Pins and rotation | `src/panel.rs`, plus `.cargo/*.toml` | `src/panel.cpp` (one constant, `kRotation`, for the rotation) |
| Display | the crate's own renderer | LVGL 9 |
| Build | `cargo build` | `arduino-cli compile` |
| Flash | `probe-rs` / `espflash` | UF2 or `picoprobe_cmsis_dap` / the ESP32 serial uploader |

The Designer works exactly the same way in both, and so does everything below about views, events, fonts and pictures. Three things are particular to C++:

- **Pictures are baked in.** LVGL draws pixels, not file names, so a design's images and composite icons are decoded when the design is saved and written into `src/ui.cpp` as an `lv_image_dsc_t`. BMP (any usual depth) and PNG (greyscale, palette and truecolour, with or without alpha) are read; a JPEG, GIF or WebP is named in the output channel with the advice to save it as PNG, and the widget draws as an empty box until it is. Transparency costs a third more flash and is used only when a picture has it.
- **The mesh is not drawn.** LVGL has no 3D rasteriser, so the toolbox lists **3D mesh** greyed out in a C++ project, with the reason on hover.
- **Fonts are LVGL's Montserrat.** A design's font is mapped to the nearest compiled-in size, and `lv_conf.h` is rewritten beside the design so the size is always available.

---

## 7. Building

- **Build** — default profile.
- **Build for Debug** — debug profile.
- **Build for Release** — release profile.

Settings: `rustyPlatform.cargoPath`, `flashProfile` (`auto`/debug/release), `defmtLogLevel`.

Output goes to the terminal; problems reported to the Problems panel.

**In a C++ project** Build runs `arduino-cli compile` with the project's own FQBN from `sketch.yaml`, writing its cache to `.arduino/build` and the artefacts to `build/`. Compiler errors and warnings arrive in the Problems pane with their file and line, so a click jumps to the code. **Clean** deletes both folders and says how much was freed; the configuration (board, port, upload method) is left alone.

Not found? The sidebar's **Toolchain** view detects `arduino-cli` and the `rp2040`/`esp32` cores and offers to install them — nothing else needs to be on the machine for a sketch to build.

---

## 8. Flashing

- **Flash** — uses `flashProfile` (auto picks).
- **Flash with Debug Profile** / **Flash with Release Profile**.
- **Flash over USB (BOOTSEL)…** — UF2 drag-and-drop via bootsel.
- ESP boards flash via `espflash`; RP boards via `probe-rs`.

Settings: `rustyPlatform.espflashPath`, `serialPort`, `rustyPlatform.probeRsPath`.

**In a C++ project** Flash asks the board's upload method: **UF2 over BOOTSEL** (hold BOOTSEL, drag the artefact) or **Debug probe (SWD)**, which programs through a Debug Probe with no port at all — the Pico 2 W on this bench is flashed that way, with `uploadmethod=picoprobe_cmsis_dap` on both the build and the upload. An ESP32 board uploads over its serial port. **Monitor** opens that port at the sketch's baud rate.

---

## 9. Debugging & Monitoring

- **Debug** — SWD debugging via probe-rs (RP). Launch config auto-generated; **Check Debug Configuration** validates it.
- **Stop Debugging**.
- **Monitor (defmt)** — RTT/serial defmt log output.
- **Show Connected Probes** — list detected probes.

probe-rs firmware can be updated via **Update Debug Probe Firmware…**. USB permissions via **Install USB Permissions (udev)…**.

---

## 10. WYSIWYG Designer

Open via **Open Designer** (or project view when `designerProject` is set). Designs `designer/panel.ui.json` and generates markup for `include_gui!`. The generated design is built in a static cell (`Designer::new_in_place`) rather than on the stack — a by-value `Designer` is tens of kilobytes and doubled the ESP32's main-task frame until it crashed at boot (see NOTES §192).

### 10.1 Layout of the designer window

The designer has three panes plus a toolbar and a footer:

- **Toolbox** (left) — grouped catalog of every widget the crate can build. Each entry can be **dragged** onto the canvas, or **clicked**, which drops it in the middle of the canvas.
- **Stage** (centre) — the canvas showing the panel at its native size, with the **view tabs** above it.
- **Properties** (right) — the selected widget's properties, events, fonts, children.
- **Toolbar/Footer** — control bar: cargo feature switches (**SD**), **Brightness** slider, **zoom** menu (50 %–300 %, including 250 % and 300 %; opens at **150 %**), layer ordering, problem verdict.

The canvas size equals the designed area (panel size turned with the rotation).

### 10.2 Dropping widgets on the canvas

1. **From the Toolbox:** drag a widget tag onto the canvas and release, or click it to drop it in the centre. A newly dropped widget is placed centred and belongs to the **view currently being edited**.
2. **Interactive widgets turn on touch:** if the board has a touch controller and touch is off, dropping a widget that declares an event (buttons, sliders, keypads, …) automatically enables touch and tells you to rebuild.
3. **Selecting:** click a widget to select it; the Properties pane shows its fields. Drag to move; resize handles resize. Whole-pixel coordinates are kept.
4. **Layering:** widgets stack in document order; the Properties/toolbar buttons move a widget up/down in the stack.
5. **Context menu:** right-click a widget for cut/copy/paste, delete, grouping, etc. Right-click a view tab to rename, duplicate, delete, or mark it as the start view.
6. **Middle-click a widget** to jump to its **code behind** (see §10.4).

Pictures: widgets can show BMP/PNG/JPEG/GIF/WebP files from the project. The extension reads the file and the panel decodes it, so the canvas shows what the board gets. A widget whose pixels are not available yet draws a dashed frame carrying the file name. An image can also carry a **Border colour**, **Border width** and **Corner radius**: the board paints that surface and *cuts the picture* to the rounded inner rectangle (an image is opaque, so the corner pixels are not drawn rather than painted over), and the canvas clips it in the same place. A card (`sd:`) image is cut the same way by the row-by-row reader. An `sd:/NAME.BMP` picture is the board's to fetch and is flagged on save while the card is off. (The Image widget's old **Mode** and **Tint** properties were removed in 0.19.2: they were build-time options of `include_gui!` that neither the canvas nor the widget could show.)

### 10.2a The touch keypad

The Keypad widget types into its own entry box and hands the finished line to the event handler on **ENT**.

- **`CLR`** empties the line, **`BKSP`** deletes one character, and the two cursor keys **`<-`** / **`->`** move
  the caret: the next character typed overwrites the one under it instead of inserting.
- **`SHIFT`** capitalises **one** character — tap it, type a letter, and the key goes back to lower case by
  itself. Tapping it again before a character is typed cancels it. It never locks capitals.
- **`CAPS`** locks capitals on until it is pressed again. The key is lit while the lock is in force, and
  every letter key says what it will type — including going back to lower case in the same frame the last
  one-shot capital is typed.
- The letters on the keys follow both states, so the keypad always says what it will type.
- The design property *shift* ("letters start in upper case") starts the keypad **locked**, which is what
  that property has always meant.
- The control row is `SHIFT · CAPS · mode · Space · BKSP`, two columns each: the Caps key took two of the
  space bar's four columns.

### 10.3 Views (tabs)
- A tab strip above the canvas holds one tab per view. Add with `+`.
- Right-click a tab to **rename**, **duplicate**, **delete**, or **make it the start view** (tab carries a dot; your order is preserved).
- **Renaming** edits the tab's caption, and the tab label changes at once. The generated `View::` name follows the caption whenever it can take it (a caption with spaces keeps its old id), and every `navigate` destination that pointed at the old name is retargeted.
- A control dropped while a tab is open belongs to **that** view, not to the main view.
- **All views** draws the other views as dashed outlines, so a widget dropped on the wrong view can be found without switching tabs.
- Every widget is compiled into the same markup; the generated `ui.rs` hides views that are not on show, so switching costs a few flag writes rather than a rebuild.
- `navigate` switches view with no code: on a click (button), on a choice (dropdown), on Enter (keypad). The destination is a design property on every widget that can raise the event. `design.show_view(View::X)` drives it from app code (timer/sensor).
- Only the active view is driven: a clock on another view is not ticked.

### 10.4 Code behind — event handlers

A widget can declare **events** (clicked, pressed, valueChanged, submitted, scroll, textInput, opened, closed, etc.). In the Properties pane, tick the events you want a handler for. The designer then:

- Writes a handler stub into **`src/ui_handlers.rs`** (the one generated file it only ever appends to, never overwrites your edits) named `on_<widget>_<event>` (e.g. `on_go_clicked`).
- Adds a dispatch arm in the generated `ui.rs` that calls `crate::ui_handlers::on_…` when the widget raises that event.
- For `navigate`, no stub is created: the switch is written into `Designer::pump` so views change with no Rust code.

**Jumping to the code behind:**
- **Middle-click** a widget on the canvas. The panel sends a `revealHandler` action; the extension opens `src/ui_handlers.rs` and places the caret on the handler's `fn`.
- Click a row in the **Events** list first to choose which handler a middle-click opens — selecting a row does not tick it. Without a selection (or when the selected event is not ticked) the widget's first event is used.

**Handler signature:** depends on the event. Most carry the widget id; `submitted` hands you `&str` (the submitted line); `scroll` carries `delta: i32`; `textInput` carries `ch: char`. The dispatch arm is generated for you; implement the body.

**Rules:**
- Handlers are appended, not replaced — your edits survive regeneration. Removing an event removes the dispatch arm but leaves the (now unused) function; it is yours to delete.
- Attributes and signatures of your functions are never changed by the AI assist either (see §17).

### 10.5 Properties, fonts, styles

- Each widget exposes the attributes the crate's parser reads (typed fields: text, int, float, bool, color, enum, asset, font, style).
- **Fonts:** a design declares fonts (BDF files, relative to project root) with an id; widgets refer to them by id. Imported system fonts keep their face/size for re-rendering. Only declared or built-in fonts are offered. The built-in picker lists only the six bitmap faces (`Tiny 3x5`, `Medium 4x7`, `Scaled 6x10`, `Medium 5x7`, `Mono 6x10`, `Mono 8x16`) — `Vector, scale 2` and `Vector, scale 3` are no longer offered, though designs that already name one still draw it. A name too long for the font list box truncates with a trailing `...` so it never runs under the dropdown handle; the stored value is unchanged.
- **Styles:** named styles plus per-widget overrides folded into one `style` expression (text/accent/background/border/corner_radius).
- **Children:** dropdown/roller/carousel (options), table (headers/rows), icon (parts) carry child grammar edited in the Properties pane.

### 10.5a The status bar

A **Status bar** is one strip with three independent features: a free-text **label** on the left, a **clock**, and a **battery gauge**. Each of the latter two has its own *show* switch and its own place — centre or right; two right-aligned features stack along the right edge (clock first, gauge at the far right) and two centred ones share the middle. One **Font scale** (1–4, `1.5` is half again) magnifies all three, so a bar stays legible on a larger panel without a second design, and each feature has its own colour (*Label colour*, *Clock colour*, *Battery colour* — the gauge goes red at 15 % or less and green while charging when unset).

**The battery input.** *Battery pin* is a list of the chosen board's **own ADC pins**, and a pin the board already uses says what for; *Battery scale* is what multiplies the pin voltage to give the battery voltage (2 for a divider that halves it, 1 when the cell is measured directly). The generated `ui.rs` carries `BATTERY_PIN`, `BATTERY_SCALE` and `battery_percent(raw)`, and the firmware samples the pin once a second and hands the gauge the result. The ADC reading is generated only while the status bar's gauge is shown and a pin is chosen: a design with no status bar, or with the gauge hidden, gets no ADC setup at all and leaves `BATTERY_PIN` as `None`. The percentage comes from a **measured single-cell Li-ion curve** (2.75 V = 0 %, 4.20 V = 100 %, 24 points, interpolated between them and clamped outside), not a straight line from empty to full — the middle of the discharge curve is nearly flat, and a straight line read 0 % on a cell that still had 10 % in it.

**Setting it from code.** All three are set at run time from `src/ui_handlers.rs` or your `main.rs`:

```rust
design.status_bar().set_status_bar_label("WiFi");   // the free text on the left
design.status_bar().set_battery(percent, charging); // 0-100, and whether it is charging
design.status_bar().set_time(hour, minute);         // 24-hour, e.g. after your own RTC read
```

The label is copied into the bar's own 24-byte ASCII field, so a line built while the program runs needs no lifetime and no `unsafe`; it truncates to what fits. Setting the same text again is not a repaint. The clock is a separate text on the same bar, so changing the label never disturbs it — the generated module keeps the clock on the wall clock and the gauge on `BATTERY_PIN`, and your code can override either.

### 10.5b The Weather widget

The **Weather (YR)** widget shows a forecast for a place the design names. It is offered on **ESP32** Designer projects only: the board fetches its own forecast over HTTPS, which needs the radio and a heap allocator. The generated `src/weather.rs` asks the YR service (`api.met.no` `locationforecast`, plus its sunrise/sunset endpoint) at boot and then **every 20 minutes**, retrying after 30 seconds when a fetch fails, and keeps today and tomorrow as data. The design's **Latitude**, **Longitude** and **Altitude (m)** are baked into that module when the design is saved, so moving the forecast to another point is a rebuild; the Wi-Fi credentials come from the keyring at build time (§13). **Fetch Forecast** in the widget's actions asks the same service from this PC once, so a location and its readings can be checked before flashing.

**Placing readings.** A widget's face is composed from up to nine readings — **Condition**, **Precipitation**, **Wind**, **Temperature**, **Feels like**, **Humidity**, **Pressure**, **Sunrise** and **Sunset** — added from the widget's item list. Each placed item is drawn as its icon with its value beneath it, and has its own:

- **position** inside the widget (drag it on the canvas, or edit **X** / **Y**);
- **icon size** in pixels (6–64);
- **colour** (`#rrggbb`, used for both icon and value);
- **Text x** — magnification of that item's value text relative to the widget's font, from `0.5` to `4` (default `1`, stepped in `0.25` by the panel), so one reading can be larger or smaller than the rest without changing the widget font.
- **Value side** — which side of the icon the item's value reads on: **Bottom** (the default, value under the icon), **Top** (above it) or **Left** / **Right** (beside it, vertically centred and reading toward the icon), so readings can pack tightly around their icons.

The widget's **Font** is the face every placed value uses. Values carry no degree glyph — ASCII fonts have none — so temperatures read as `21C`. Before the first forecast arrives each value is a dash (`--:--` for sunrise and sunset); a design with no placed readings draws the widget's default card face instead, with its cloud icon and placeholder rows.

**Day buttons.** Ticking **Day buttons** docks a bar along the widget's bottom holding a **Day 0** and a **Day 1** label, each centred in its half of the width and each button ringed by a one-pixel hairline of its own ink — which turns white for as long as the button is held, the touch showing on the button and not on the widget's border: on the board a tap (or click) on either half moves the face to that day's readings. The button for the day the face shows wears **red** — label and hairline alike — so the last selection stands out: Day 0 is red by default, and tapping Day 1 moves the red to Day 1 and returns Day 0 to the button ink. The bar can take a **Button font** of its own — the widget's font otherwise — is drawn in **Button colour** (the panel's text colour by default), and **Button size** magnifies both labels from `0.5` to `4` (default `1`), the bar and its touch targets growing with the larger labels.

**Markup and the board.** Placed items travel through `src/ui.kdl` in the widget's `fields` attribute as `fields="condition:17,12,14,#e6edf3;wind:10,40,18,#ff0000,1.5,right"` — `id:x,y,size,#rrggbb`, with an optional fifth `text_scale` written only when it is not `1` and an optional sixth `orientation` (`bottom`, `top`, `left` or `right`) written only when it is not `bottom`. The codegen parses it into `WeatherField::new(...)` calls (plus `.with_text_scale(...)` / `.with_orientation(...)` when set), and the board's `YrWeatherWidget` draws each item at its position and size in its own colour with its value on the chosen side, clipping scaled text to the widget. The day-button bar travels as the widget's own attributes — `day_buttons=true` with `button_font`, `button_color` and `button_scale` beside it, each written only once it differs from the default — and the codegen writes `day_button_scale` onto the board's `YrWeatherWidget` when the scale is not `1`; a press inside either half of the drawn bar selects that day and the face redraws with its readings. The generated `ui.rs` declares `HAS_WEATHER` and exposes `set_forecast`; `main.rs` hands the fetched forecast to the design as it arrives and the board repaints with the real readings.

### 10.6 Touch, SD, backlight

- **Touch:** enabling touch is required for interactive widgets; the designer flips it on when you drop an interactive widget (rebuild needed).
- **SD switch:** cargo feature; card filesystem pulled in only when on. `sd:/NAME.BMP` images flagged on save while off. On the ESP side this is the CYD's card; a Pico module's socket is its own four pins, separate from the panel bus.
- **Brightness slider:** sets `BACKLIGHT_BRIGHTNESS` in `.cargo/esp-config.toml` at compile time (0–100%). Only for panels with a BL pin; inverted for active-low. A project that omits it is fully on.

### 10.6a The Designer on a Raspberry Pi Pico

A Pico has no soldered panel, so there the panel is a **project** fact: which module, and which GPIOs it is wired to. Picking **Designer** on `pico`, `pico2`, `picow` or `pico2w` opens a panel of inputs for:

- **the module** — a 1.54" ST7789 (240×240), a 2.8" ILI9341 with XPT2046 touch (240×320) or a 4" ST7796 with XPT2046 touch (320×480);
- **the panel's pins** — SPI bus, SCK/MOSI/MISO, CS, DC, RST, BL, and the touch CS/IRQ when the module has a controller;
- **the card socket's pins** — its own four, separate from the panel's (sharing the bus stays allowed).

The same `validateWiring` rules decide what the Designer accepts and what the generator writes, so the two cannot disagree. The pins are written into a generated `src/panel.rs` that the Designer rewrites; `src/main.rs` is written once and never rewritten, so your own loop is safe. Templates are `designer`, `display` (a panel diagnostic) and `sdcard`.

No Pico has an RTC on the chip: `pico` and `pico2` start their clock from **the time they were flashed**, and `picow` / `pico2w` use **Wi-Fi SNTP** (with a setting reserved for a battery-backed module).

### 10.7 Clock designs

A design with a clock starts a serial time listener automatically (host PC time), closes it for Flash/Monitor, and restarts after flash. The hour-number distance inside the tick ring is *Number inset* (character widths, 0.1 steps).

**The hands.** Each of the three hands has its own colour and its own stroke width in pixels: **Hour width**, **Minute width** and **Second width** take `1` to `8`, the shipping `3`, `2` and `1` by default, and a design that names none of them keeps the look it was drawn with. The widths travel in the markup as `hour_width`, `minute_width` and `second_width` — written only once they differ from the default — the canvas draws the same stroke, and the C++ (LVGL) export carries them through its own standing scale (5, 3 and 2 at the defaults).

**The date block.** A clock draws the calendar under its pivot, in this order from the top:

1. **Month and year** — e.g. `NOVEMBER 2026`.
2. **Day of the week** — e.g. `MONDAY`.
3. **The day number** in a rounded box, e.g. `23`.

All three lines share one **Date font** (the clock's own font by default) and one **Date colour**, and each has its own **size** in 0.1 steps: `1` is the face's own size, `1.5` is half again (the glyph pixels are resampled, so it is not rounded to the next whole step), and `2` is twice. *Date offset (up)* moves the whole block by pixels, positive up, like *Number inset* moves the hour numbers. A switch hides each line; the **Date box** group sets the day number's fill, border colour and thickness, corner radius and fill opacity.

The Year, Month and Day are a design-time snapshot (a new clock starts from today's date). At run time the board's RTC takes over: an ESP keeps the calendar across a reset, a Pico starts from the time it was flashed (`pico`/`pico2`) or from Wi-Fi SNTP (`picow`/`pico2w`), and the host's dated `TIME` line corrects it when a PC is on the cable. Midnight rolls the day, month and year.

Backlight: dimmable 0–100% via PWM on BL pin, compile-time `BACKLIGHT_BRIGHTNESS` in `.cargo/esp-config.toml`. Offered only for panels with a BL pin; inverted for active-low. Projects not mentioning it are fully on.

---

## 11. Clock & Time Sync

A design's clock follows the host PC's time, set/served over the serial port (board asks `TIME?` when the RTC was never set), kept in the chip's RTC. The RTC holds the **calendar as well as the time**, so a clock's date block survives a reset and rolls at midnight. Boards without a PC fall back to Wi-Fi SNTP via generated `src/net.rs`.

Host writes the dated line `TIME YYYY-MM-DD HH:MM:SS` and then a bare `TIME HH:MM:SS`, so the calendar day is handed over too and survives power cycles without a network. A bare line keeps whatever date the RTC already had.

New ESP projects bake in the host's UTC offset. A Pico seeds its date and time from the build (`RUSTY_EPOCH` in `.cargo/config.toml`, refreshed before every build). Hour-number distance inside the tick ring is a design property (*Number inset*, in character widths, stepped by 0.1).

---

## 12. SD Card (CYD)

Note: work in progress. Will add SD card file system feature to all target boards.
Designer shows **SD** switch in control bar for Sunton CYD (only board with a card). It's a cargo feature because enabling the card pulls the FAT filesystem (`embedded-sdmmc`) into the build. Dedicated `sdcard`/`board` templates always include it. Designs naming `sd:/NAME.BMP` images flagged on save while card is off.

---

## 13. Wi-Fi Credentials

- **Set Wi-Fi Credentials…** / **Clear Wi-Fi Credentials**.
- The credentials are kept in the editor's keyring, never in a settings file and never in the project tree.
- They are **read at build time**: the generated code has `option_env!("WIFI_SSID")` and friends, and the extension passes the stored values to the *cargo* process when **it** builds, flashes or debugs. So a build made in a plain terminal, or one whose environment lacks them, ships the placeholders — the log then shows `clock: joining YOUR_WIFI_SSID` and `association failed … NoAccessPointFound`, and the clock keeps printing `TIME?` because no time ever arrives. Build and Flash from the extension (or export `WIFI_SSID` / `WIFI_PASSWORD` yourself) after setting them.
- A static address is optional (`a.b.c.d/prefix` plus the router); leaving it empty uses DHCP. `TZ_OFFSET_MINUTES` in `.cargo/esp-config.toml` turns the UTC answer into the time on the glass.
- The Weather widget's board-side fetch uses these same credentials and the same Wi-Fi link (see §10.5b).

---

## 14. Toolchain Management

- **Check Toolchain** — verifies rustup, targets, probe-rs, espup, espflash.
- **Install Missing Toolchain…** — one-click installer with SHA-256 checks for prebuilt probe-rs.
- **Install ESP Toolchain (espup + espflash)…**.
- **Add Cargo to PATH…** — if cargo not on PATH.
- **Install USB Permissions (udev)…** — Linux udev rules.

---

## 15. Crates.io Library Manager

Curated catalog + sparse index integration. Commands: **Add Dependency…**, **Show Dependency in Cargo.toml**. Manage project crates from the Project view.

---

## 16. AI Assist

Optional, fully local, privacy-first. See `AI_ASSIST.md` for full details.

Summary:
- Two inference engines: **llama.cpp** (external OpenAI-compatible) or **The extension's own runtime** (bundled, builds llama.cpp); the engine's own settings are the only ones the form shows.
- **Agent on**: the model edits the project and builds it (with up to three repair rounds) instead of describing the change; **Revert** puts the last turn back, leaving files you edited afterwards alone.
- Models: your own llama-server (extension offers to download prebuilt server + 27B model), any Hugging Face `.gguf`, or bundled runtime/LM Studio.
- Two modes in panel: Full Assist and Rust Assist (`//~ keyword`) — the same mode in a `.cpp`/`.ino` file, with C++ and LVGL examples. See §6a.
- The chat reads the **selection** (numbered, with a marked window), the **Problems pane** (errors first, deduplicated) and the **Debug Console** of a `probe-rs` session (output, `[stopped]`, `[exited]`). **Console only** sends just the console.
- **Enter** sends, **Shift+Enter** starts a new line, **Abort** stops the answer in flight; the log follows the newest row until you scroll up.
- Implement in Function: insert `✎ AI` block, type request as comments, `Ctrl+Alt+Enter` to send. Answer opens as diff; Apply/Discard.
- Chat code blocks get an **Implement …** button; a quoted or elided answer is refused, with the complete block, the line fix or a re-ask offered instead.
- Fix the Build…: runs cargo check, fixes first error, rebuilds, keeps fix if closer, undoes otherwise.
- Quick Fix menu on a squiggle: **Fix with the AI assist** (whole function) and **Fix this line with the AI assist** (one line, bracket-balanced, 200-token budget).
- Learn House Rules: measures project idioms, keeps chosen ones into `rustyPlatform.assistant.conventions`.
- Conversations per project, kept in the project's `chats/` folder (one JSON file each, git-ignored) and listed in the panel's selector; editor tab mode for second monitor.

Settings under `rustyPlatform.assistant.*` — see §19.

Nothing leaves your machine. No API keys.

---

## 17. Packaging & Backup

- **Publish .deb** / **Install .deb** — package firmware and helper scripts into `.deb` installers.
- **Back Up Project** — archive project.

---

## 18. Settings Reference

### General
| Setting | Default | Description |
|---|---|---|
| `rustyPlatform.cargoPath` | "" | Explicit cargo path; empty auto-detect |
| `rustyPlatform.probeRsPath` | "" | Explicit probe-rs path |
| `rustyPlatform.espflashPath` | "" | Explicit espflash path |
| `rustyPlatform.lcdRotation` | 0 | 0/1/2/3 (90° steps) |
| `rustyPlatform.flashProfile` | auto | auto/debug/release |
| `rustyPlatform.serialPort` | "" | Serial port |
| `rustyPlatform.defaultBoard` | pico | Default board |
| `rustyPlatform.defmtLogLevel` | debug | defmt log level |
| `rustyPlatform.revealTerminalOnRun` | true | Reveal terminal on run |
| `rustyPlatform.promptMissingRequirements` | true | Prompt for missing reqs |

### AI Assist (`rustyPlatform.assistant.*`)
| Setting | Default | Description |
|---|---|---|
| `enabled` | false | Master switch |
| `stopServersAtStartup` | true | Stop servers at startup |
| `backend` | off | off/external/bundled |
| `endpoint` | http://127.0.0.1:1234/v1 | OpenAI-compatible base URL |
| `model` | "" | Model id (external) |
| `modelPath` | "" | Bundled model path |
| `threads` | 0 | Threads |
| `contextSize` | 4096 | Context size |
| `gpuLayers` | 0 | GPU layers |
| `bundledBackend` | cpu | cpu/gpu backend |
| `loadContextLength` | 0 | Load context length |
| `loadGpu` | auto | auto/cpu/gpu |
| `loadTtlSeconds` | 0 | TTL |
| `gpuVramGb` | 0 | GPU VRAM (if undetected) |
| `llamaServerPath` | "" | llama-server binary |
| `llamaServerArgs` | "" | Extra args |
| `llamaServerModelPath` | "" | .gguf for your server |
| `llamaServerService` | "" | systemd unit name |
| `llamaServerStartTarget` | unit | unit/process |
| `timeoutSeconds` | 60 | Idle timeout |
| `maxTokens` | 8192 | Max answer tokens (64–16384, or -1 for unlimited) |
| `temperature` | 0.2 | Sampling temp |
| `showDiff` | true | Review diff before apply |
| `tools` | true | Tools on: file-system, terminal and build access for the model |
| `internetTools` | false | Internet on: `web_search` and `fetch_web_page` for datasheets, pinouts and library docs |
| `agentEdits` | false | Agent on: edit the project and build it; snapshot + Revert per turn |
| `verifyAfterApply` | true | Offer cargo check after apply |
| `conventions` | [] | House rules |
| `ignoreHostCheck` | false | Run despite host check |

---

## 19. Troubleshooting

- **Cargo not found**: run **Add Cargo to PATH…** or set `rustyPlatform.cargoPath`.
- **Probe not detected**: install udev rules, update probe firmware, check USB cable.
- **ESP flash fails**: verify `espflashPath`, serial port, board in bootloader mode.
- **AI model won't load**: run **Status and Hardware Check**; check host RAM/VRAM; use *Use it anyway* if needed.
- **The AI writes a JSON tool call instead of running it**: the `llama-server` in front of the model was started without `--jinja`, so it has no native tool calling — the tool schemas go to the model as text and it answers in kind. The assistant still reads that call and runs it; for native tool calling, add `--jinja` to the server's arguments (LM Studio does this itself).
- **Designer pictures missing**: ensure files exist in project; SD images need card enabled.
- **Clock not syncing**: ensure serial monitor not occupying port; check UTC offset setting; for Wi-Fi designs check the credentials were set *and* that the build came from the extension (see §13 — the SSID is baked in at compile time, and a terminal `cargo build` ships `YOUR_WIFI_SSID`).
- **rust-analyzer shows a `build.rs` panic about `xtensa-esp32-elf-gcc`**: projects made before 0.19.23 panicked there. Update the project's `build.rs` to the current one (or regenerate the project). From 0.19.23 the missing linker is a `cargo:warning` and checking works without it — `cargo check` never links.
- **Flash fails with "port busy" / cannot open the serial port**: something else holds it — the Designer's clock listener, a Monitor terminal, or a leaked redirection in an old terminal tab. `lsof /dev/ttyUSB0` names the holder; close that tab or run `exec 3>&-` in it.

---

## License

MIT OR Apache-2.0. See `LICENSE`, `LICENSE-MIT`, `LICENSE-APACHE`.

Repository: https://github.com/OomNiel/grumpy-rusty-platform.git
