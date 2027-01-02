# Monsoon (working title) — Game Concept

Status: concept plus first planning decisions. Tech is a recommendation, not a decision. Historical details were checked on 2026-12-21; sources and the items still unverified are in monsoon-history-check.md. That level of checking is accepted as good enough; no further history work is planned.

## Companion documents

| Document | What it holds | State |
|---|---|---|
| monsoon-history-check.md | A verdict and source link for every port, good, ship, sailing window, and Portuguese date in this concept | Done. Its corrections are applied below. |
| monsoon-patrons.md | The patron system: 12 patrons, favor templates, grants, rivalries, and what the Portuguese years do to each | Adopted as the working design. |
| [Monsoon: visual style](https://claude.ai/artifact/RZMphwh1LzCy4io2XAx2Fa) | Three style directions with palettes, image sizes, prompt templates, and sample prompts | Waiting on test images. |
| monsoon-style-test-prompts.md | The nine sample prompts from the style document, ready to paste into an image model | Used. Look 1 was chosen from the results. |
| [Monsoon: where the pictures go](https://claude.ai/artifact/G6mipYJgNueaeKUb3JnhND) | Mock-up of the game's screens. Row 2, left, is the chosen port screen. Row 4 is the chosen sea chart. | Done. |
| monsoon-chart-reference.py, monsoon-chart-whole.jpg, monsoon-chart-close.jpg | The script that drew the chosen sea chart, and its two pictures | Reference for the look only. The game redraws it in its own code. |

## One-line pitch

A calm, open-world trading and voyaging game set on the Indian Ocean from about 1480, where the seasonal monsoon wind decides when you can sail and a life at sea plays out from first ship to retirement.

## Inspirations and what we take from each

- **Uncharted Waters: New Horizons** — depth of economy, ships, crew, exploration, and the quick pace of play.
- **Pirates! Gold** — a living political world and a finite career that ends in retirement and a summary of your life.
- **Oregon Trail** — a favorite, but explicitly *not* the feel we want (see Design rules).

Nothing is borrowed from any of them: no names, characters, story, art, music, or text. Mechanics and real history only.

## Design rules

1. **Travel is the game.** Voyages cost time, supplies, and risk, and planning them is the main skill.
2. **Knowledge compounds.** Knowing what is cheap where, and when the wind turns, is the real progression.
3. **The map is a web.** Many routes, round trips, and reasons to revisit ports. Never a single line of stops.
4. **Supplies are a planning problem.** Running short comes from a decision the player made, not a random event.
5. **Bad luck is seasoning.** Storms and setbacks cost time and money; they rarely end a run.
6. **Trade first, combat occasional.** Fighting exists but is never the main loop.
7. **Fast.** Quick turns, minimal waiting, no button mashing. Idle time (waiting on wind) is skipped through with choices, not sat through.

## Setting

- **Where:** the Indian Ocean trading world, from the East African coast through Arabia, India, and Southeast Asia to southern China.
- **When:** starts around 1480. One fixed start; no selectable eras.
- **Tone:** historically grounded. Real ports, goods, ship types, and powers; invented people.

### Signature mechanic: the monsoon calendar

The wind reverses with the seasons. In summer (roughly June to September) it blows toward India. In winter (roughly November to March) it blows toward Arabia and Africa.

The year is not two usable halves, though. The summer wind at full strength is too violent to sail in and shuts India's west coast for about four months. The real sailing windows are the edges of the summer wind (April to May, and late August to September) and the calmer winter season.

The player plans around these windows. Miss one and you wait in port for months, paying wages while rivals take your market. Sailing against the wind is possible, but about four times slower and hard on supplies and crew.

The calendar is predictable in outline but not to the day: the turn arrives a little early or late each year, so there is a real "is it clear yet?" question at the edges of each season.

### The late-game shock

In 1498 the Portuguese arrive by sea, and over the following two decades they seize or attack key ports and try to control trade by force and by selling passes. The player spends the early career mastering the old world and the late career deciding how to live in the new one: buy passes, route around them, or resist.

Key dates: passes are sold from 1502. Kilwa and Mombasa are sacked in 1505. Muscat and Hormuz are attacked in 1507. A combined fleet loses to the Portuguese off Diu in 1509. Goa falls in 1510, Malacca in 1511, and Hormuz for good in 1515. Aden beats off its attack in 1513, and Calicut is bombarded several times but not taken.

## The player

- **Origin:** choose one of a few backgrounds. Origin sets home port, starting ship, and where you are trusted at the start. Candidates:
  - Swahili, from Kilwa
  - Arab, from Aden or Hormuz
  - Gujarati, from Cambay
  - Malay, from Malacca
  - Overseas Chinese, based in Malacca. Private sea trade from China was banned in this period, so a Chinese merchant abroad is outside his own country's law.
- **Story:** none scripted. The world and the player's choices provide it.
- **Career:** finite. The character ages and eventually retires. A full career runs roughly 1480 to 1515–1520. See Retirement.

## Core loop

1. In port: check prices, rumors, and the wind calendar.
2. Buy cargo, load supplies, hire or pay crew.
3. Choose a destination and route that the season allows.
4. Sail: time passes, supplies drain, events happen.
5. Arrive: sell, repair, build reputation, learn something new.
6. Repeat with better knowledge, a better ship, and wider reach.

## Systems

| System | What it does |
|---|---|
| Calendar and wind | Seasons decide which routes are open, fast, slow, or closed. |
| Trade and prices | Regional goods, prices that respond to supply, demand, and events. |
| Supplies and crew | Food, water, wages, morale. Limits how far you can go. |
| Ports | Market, shipyard, tavern, a ruler or authority, a place to wait out the season. |
| Reputation and patrons | Standing with rulers and merchant communities. Rulers ask favors and reward them. |
| Chart and exploration | The player's chart starts mostly blank. Real unknowns sit at the edges of the trading world. |
| Rivals | Other merchants and powers pursue their own goals whether the player is there or not. |
| Encounters and combat | Pirates and hostile ships. Resolved quickly with a few choices (run, pay, fight); outcome depends on ship, crew, and guards. |
| Fleet | Start with one ship, grow to a small fleet. |
| Aging and retirement | The career clock. Ends the game with a life summary. |

## Decisions so far

### Movement and time

- **Free movement** on a world map, not fixed routes between ports.
- **Continuous time with pause**, plus speed settings so long crossings stay quick.

### Time in port

Port is a menu of things to do, each costing time or money:

- **Tavern:** rumors, crew for hire, and talk about whether the wind has turned.
- **Market:** buy and sell.
- **Shipyard:** repairs and refits, which take days and make good use of a wait.
- **Ruler or authority:** audiences, favors, permissions.
- **Sleep:** pass one day and see whether conditions have changed.
- **Wait for the wind:** skip ahead to the turn of the season in one step, paying the wages and upkeep for that time.

### Retirement: estate and standing

The career ends in a life summary built around what the player retires to.

- **Property**, in tiers: from a modest house in a port, up through a merchant's compound, to a large estate with land.
- **Standing:** titles or offices granted by a ruler.
- **How it is earned:** not only bought. Rulers and other important people ask favors (deliver something scarce before the season closes, carry an envoy, bring back something rare), and reward them with privileges, titles, and land grants of varying quality.
- **Late-game risk:** where the grant sits matters. A fine estate in a port the Portuguese later seize is a different retirement than a modest one somewhere safe.

Where each port stands by 1520:

| Outcome | Ports |
|---|---|
| Taken or garrisoned | Sofala, Kilwa (1505 to 1512 only), Muscat, Hormuz, Goa, Malacca, Colombo |
| Attacked but not held | Mombasa, Calicut, Aden |
| Allied with the Portuguese by choice | Cochin, Malindi |
| Not seized in this period | Mogadishu, Cambay, the Maldives, Bengal, Pegu, Ayutthaya, Gresik, Banda, Guangzhou |

The full design for this system is in monsoon-patrons.md.

History note: the evidence supports houses and status. On the Swahili coast and at Calicut, a stone house in the merchant quarter marked a leading trader. Land grants to foreign merchants were not found in the sources for most ports. Land stays as the top property tier anyway, as a knowing liberty.

### Size

- **First milestone:** about 10 ports.
- **Full game:** 30–40 ports as a target. Ports are data rows, so the number can grow cheaply later.

### Art and audio

- **Start with placeholders.** The world map is drawn from coastline data and needs no art to be playable.
- **Generated art later**, made with an image model and guided by Claude in the browser, used where a still picture carries the mood: port scenes, portraits, ships, goods.
- **Consistency rule:** fix a palette, an image size, and a style description up front and reuse them for every image.
- **Audio comes later.**

## Tech recommendation

The owner will play the game, not review the code, so the stack is chosen for one thing: how much of its own work the builder can check automatically. Language matters less than that. Most bugs in a game like this are wrong rules and broken state, which no compiler catches. Tests and automated play catch them.

- **Language:** TypeScript in strict mode, with HTML and CSS. The compiler is the first reviewer.
- **Map:** drawn on a 2D canvas. A rendering library is allowed if the builder wants one, but the map is simple enough not to need it.
- **Sea chart look:** match monsoon-chart-whole.jpg and monsoon-chart-close.jpg. The layers, bottom to top:
  1. Deep-sea fill, with a lighter band along every coast.
  2. Rows of small wave arcs over all the water.
  3. Three thin pale lines that follow the coast.
  4. Land fill, tinted darker just inside the coast.
  5. Dune marks in deserts, hills along mountain ranges, palms near the wetter coasts (thinning inland).
  6. An ink coastline. Islands too small to see are drawn as inked dots.
  7. A red dashed line offshore where a coast is closed, with a name plate saying so.
  8. Wind marks, the course line, and the ship.
  9. Towns as small domed houses, each with a name plate.
  10. A compass rose, a ruled red-and-gold frame, and paper grain over everything.
- **Chart data:** the coastline is drawn from the vector outline. The land/sea grid below is still what decides where a ship can go.
- **Port screens:** ordinary HTML and CSS, since they are mostly tables, lists, and buttons.
- **Three layers, kept separate:**
  1. *Simulation* — world state, calendar, wind, prices, voyages. Pure logic with no dependence on the screen, so it runs headless.
  2. *Map renderer* — reads the simulation, draws the canvas.
  3. *Port UI* — reads the simulation, shows the menus.
- **Deterministic simulation:** a fixed time step and a seeded random source, so any bug can be replayed exactly.
- **Verification, all required:**
  1. *Rule tests* — every rule (wind, prices, supplies, wages) has a test before it counts as done.
  2. *Soak test* — a scripted player runs thousands of whole careers headless and checks that nothing impossible happens: no negative money, no broken prices, no ship with nowhere to go, no career that cannot end.
  3. *Screen tests* — a browser automation tool (Playwright) clicks through every screen, takes screenshots, and fails on any error.
- **Game data in JSON:** ports, goods, ship types, wind tables. Checked against a schema at startup, so a bad data row fails loudly instead of quietly.
- **World map:** a land/sea grid generated once by a script from Natural Earth coastline data (public domain), then stored as data.
- **Saves:** files on disk, versioned, validated on load, with automatic rolling backups. A long career should never be lost to one bad save.
- **Running on Windows:** packaged as a desktop app with a normal shortcut. Electron keeps the whole project in one language; Tauri is a lighter alternative that adds a Rust toolchain.

**Alternatives considered:**

- **Rust or C# with a native game framework.** A stricter compiler, but menu-heavy screens take more code and the builder cannot check its own screens as easily.
- **Godot.** A real engine with Windows export and strong 2D tools, but its workflow centres on an editor the builder cannot see.

Tool choices and versions should be confirmed at build time.

## Content sketch

Sources for every item are in monsoon-history-check.md.

- **Goods:** pepper, cinnamon, cloves, nutmeg, mace, gold, ivory, horses, cotton cloth, silk, ceramics, frankincense, pearls, tin, rice, timber, cowrie shells.
  - *Ceramics:* Thai and Vietnamese ware early on. Chinese porcelain was scarce for most of the century and returns from about 1488.
  - *Cotton cloth* is what the spice islands want in exchange for spices.
  - *Optional additions:* coir rope, dried fish, tortoise shell, sandalwood, gems.
- **Candidate ports:**
  - *East Africa:* Sofala (a dependency of Kilwa), Kilwa (a fading power by 1480), Mombasa, Malindi, Mogadishu.
  - *Arabia and the Gulf:* Aden, Muscat (governed for Hormuz), Hormuz.
  - *India and Ceylon:* Cambay, Diu, Goa, Calicut, Cochin (minor until 1500, under Calicut's thumb), Colombo, Pulicat, Chittagong.
  - *Islands:* the Maldives.
  - *Southeast Asia:* Pegu (reached through its seaport, Martaban), Pasai, Malacca, Gresik, Ternate, Tidore (small; Ternate's rival), Banda, Ayutthaya.
  - *China:* Guangzhou, restricted. Legal trade enters only with a tribute mission; everything else is smuggling.
  - *Optional:* Pedir.
- **Ships:** see the Ships section.

## Out of scope

- Selectable eras or multiple start dates
- Scripted character storylines
- Full turn-based tactical battles
- Multiplayer
- Anything taken from the inspiration games
- Enslaved people as a tradeable good

## Constraints

- Single player, built for one person's own use.
- Runs on Windows.
- The owner plays the game and does not review the code. Being playable and free of bugs outranks every stylistic preference.
- Any language and any packages are allowed.

## Starting values (all tunable, to be balanced in play)

None of these are settled. They are first guesses so the build can start, and every one lives in a data file, not in code.

- **Time:** one game day is about 3 real seconds at normal speed. Speed settings of 1×, 2×, 4×, and 8×, plus pause.
- **What that feels like at normal speed:** a coastal hop of a few days takes 10–15 seconds, a regional leg of one to two weeks takes 30–45 seconds, and an ocean crossing of three to five weeks takes one to two minutes.
- **Map grid:** about 25 km per tile, roughly 440 × 250 tiles for the whole region. Narrow straits (Hormuz, Bab-el-Mandeb, Malacca, Sunda) are checked by hand so they stay open.
- **Ship speed:** roughly 6–9 tiles a day running with the monsoon, 3–5 in an ordinary fair wind, and about a quarter of that against the wind. Only the first figure comes from recorded voyages (a 1498 crossing from East Africa to India took 23 days; the return against the wind took nearly three months).
- **Wind:** a table by sea region (about nine regions) and month, giving direction and strength. Speed depends on the ship's angle to the wind: fast with it, moderate across it, very slow against it. Build the first table from the sailing windows in monsoon-history-check.md, section 5.
- **Closed season:** India's west coast is closed June to September. The south Arabian coast is hard going in the same months.
- **Where the monsoon ends:** it fades south of Kilwa. Kilwa to Sofala is its own short leg with its own windows: south from mid-November to early January, north from mid-April to mid-May. This is why Kilwa was the middleman for Sofala's gold.
- **Turn of the monsoon:** each year the turn falls within about two weeks either side of its usual date. Tavern talk narrows the guess as it approaches.
- **Not yet known:** sailing windows for the Bay of Bengal (sources conflict) and for the seas east of Malacca. These matter only when the eastern half is built.

## Ships

- **Count:** about 8 ship types the player can own, plus 2 Portuguese types as rivals. The first milestone needs only 2 or 3.
- **Candidates:**
  - *Mtepe:* Swahili sewn boat. The boat is right for the period; the name is recorded only later.
  - *Sanbuq:* small to mid-sized and double-ended in this period, not the modern square-sterned ship of the same name.
  - *Jalba:* Red Sea sewn boat.
  - *Large Gujarati merchantman:* real and very large, but no period name was found. Keep the plain label.
  - *Dhoni:* Maldives. Use of the name in 1480 is unconfirmed.
  - *Lancaran:* Malay, fast, oared, shallow. More galley than freighter.
  - *Jong:* very large Javanese freighter.
  - *Fujian junk:* deep-keeled ocean ship. Illegal to sail abroad under Ming law.
  - *Rivals:* caravel and nau.
- **What distinguishes them:** cargo space, speed, how well they sail against the wind, crew needed, draft (which ports and rivers they can enter), sturdiness, price, and hull construction. Western-ocean hulls were sewn together with cord; Chinese hulls were nailed. That gives a real difference in sturdiness and repair.
- **Where to buy:** each type is sold only in its home region, which is one more reason to travel.
- **Wording:** "dhow" is a later European catch-all. Do not use it inside the game.

## Decided on 2026-12-21

1. **Patron design:** monsoon-patrons.md is the working design.
2. **Diu** is its own port.
3. **First milestone ports:** Goa replaces Cochin. Cochin returns with the patron system, where being weak early and safe late is the point of it.
4. **Tidore** is a small port, added when the eastern half is built.
5. **Mombasa** becomes a full patron, as Malindi's rival. The other unbuilt patrons wait.
6. **Land** stays as the top property tier, as a knowing liberty.
7. **Enslaved people** are not a tradeable good in this game.
8. **Window size:** the game targets 1920 × 1080.

9. **Visual style:** look 1, Painted page, from the visual style document. Its colors are used for menus and text.
10. **Port pictures:** painted, as the image model makes them. Not reduced to pixels. Every port gets its own picture eventually; the first version can use a placeholder.

11. **Sea map:** a painted chart in look 1, drawn by the game from real coastline data. It is one map at any zoom: zoomed out it is the planning chart, zoomed in it is the sailing view. No tiles. A plain flat map and a Sega-style tile map were tried first and rejected.

## Still open

Nothing on the design side.

A later improvement, not needed for the first version: have the image model paint the small map pieces (a hill, a palm, a town, the ship) in look 1, for the game to stamp onto the chart in place of the simple drawn symbols.

## Suggested first milestone

The western half of the ocean only: about 10 ports from the East African coast through Arabia to the west coast of India and Ceylon (Kilwa, Mombasa, Mogadishu, Aden, Muscat, Hormuz, Cambay, Goa, Calicut, and Colombo). This is where the monsoon crossing is cleanest, and it keeps the first map small.

Included: the wind calendar, free movement with pause and speed control, 2 or 3 ship types, about 8 goods, supplies, crew wages, time in port, and saves. Not yet: combat, rivals, patrons, retirement, or the Portuguese.

Purpose: find out whether the pacing and the monsoon planning are fun, and tune the starting values, before building anything else.

## Changed by the owner on 2026-12-29

Two lines above no longer hold (`docs/plan-voyage.md`, section 7, answer 7): a hostile ship is a chase that can be run from, not an encounter "resolved quickly with a few choices"; and the sailing view and the whole-ocean planning chart are two views, not "one map at any zoom". Whether the setting stays the monsoon is undecided.
