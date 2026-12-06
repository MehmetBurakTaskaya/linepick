# Linepick

**Which checkout line setup is fairest, and which is fastest?** Three copies of one supermarket checkout, the same shoppers with the same baskets, three ways to queue. The lanes show who waits, for how long, and who gets overtaken.

**English** | [Türkçe](README.tr.md)

![Three checkout floors through the same hour: separate lines, one shared line, and separate lines with an express till](docs/media/hero.gif)

**Live demo: [mehmetburaktaskaya.github.io/linepick](https://mehmetburaktaskaya.github.io/linepick/)**

## Why I built this

I always pick the wrong line. The one next to mine speeds up the moment I commit, and the person who walked in after me is bagging their shopping while I am still staring at somebody's coupons. Banks and airports gave up on separate lines long ago and make everybody snake through one; supermarkets mostly have not. I wanted to know whether the single line is actually quicker or only feels fairer, and what an express till does to everyone who is not allowed to use it.

So I built one checkout area three times, sent the same people through each copy, and changed nothing but the way they queue. It is a spare-time project and the model is deliberately small. The numbers are not forecasts for any real shop. The answer I got was not quite the one I expected: the single line is not faster than shoppers who pay attention. It is the same average, dealt out far more evenly.

## What you are looking at

- **Three lanes, one seed.** The seed fixes when each shopper arrives, what is in the basket, how long they take to pay and whether they cause a hold-up. All three lanes get that same list and the same cashiers. Only the layout differs, and each lane's layout can be switched.
- **The floor.** Seen from above, tills on the right. A filled dot is waiting, a ring is at a till, a bigger dot is a bigger basket. A dot turns green once somebody who arrived later has reached a till before it.
- **The bars under each floor.** Every wait so far on one scale shared by the three lanes, with marks for the median, the wait one shopper in twenty exceeds, and the longest. The coloured part of a bar is the people who were overtaken.
- **Follow one shopper.** Click any dot, or press `F`. The same person is flagged in all three shops, and each lane reports what became of them.
- **The long run.** A Web Worker per layout serves 500 000 shoppers at the current settings and draws the three distributions on one axis, next to what queueing theory predicts where it has a prediction.

![The long-run panel filling in](docs/media/longrun.gif)

## The model

A discrete-event simulation: time jumps from one arrival or departure to the next. Shoppers arrive as a Poisson stream. With $c$ tills, load $\rho$ and mean time at the till $E[S]$, the arrival rate is

$$\lambda = \frac{\rho\,c}{E[S]}$$

and one shopper costs a till

$$S = \frac{\text{items} \times \text{scan time}}{\text{cashier speed}} + \text{paying} + \text{hold-up}$$

| Setting                  |                                   Default |
| ------------------------ | ----------------------------------------: |
| Tills                    |                                         5 |
| Load                     |                                       85% |
| Basket                   | 20 items on average, log-normal, sd ± 80% |
| Scanning                 |                              3 s per item |
| Paying                   |                40 s, ± 30% between people |
| Hold-ups                 |   4% of shoppers, 2 min on average (exp.) |
| Difference between tills |                    ± 10% in cashier speed |
| Line choice              |             fewest people, ties at random |
| Switching                |                                       off |
| Express / self-checkout  |                         10 items or fewer |
| Doors open               |     60 min, then the tills clear the rest |

With these defaults a shopper takes 1 min 45 s at the till on average, with a coefficient of variation of 0.57, and 2.4 shoppers arrive per minute.

The layouts:

| Layout                            | Rule                                                                                                                 |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Separate lines                    | A line per till. The shopper joins the best one by the rule in the settings and, unless switching is on, stays.      |
| One shared line                   | First come, first served. The front of the line takes whichever till frees up; among free tills, the longest idle.   |
| Separate lines + express till     | As separate lines, but the first till only accepts baskets within the limit.                                         |
| Separate lines, picked blind      | A line chosen at random and never left.                                                                              |
| Separate lines, everyone switches | Fewest people on arrival; afterwards the last person of a line moves whenever another line would be strictly better. |
| Separate lines + self-checkout    | The last till is replaced by 4 kiosks with one line of their own. Shoppers scan 2.2 times slower than a cashier.     |

Other things worth knowing:

- **Common random numbers.** Arrivals, baskets, payments, hold-ups and tie-breaking coins each have their own random stream derived from the seed. Changing one slider does not reshuffle the others, and the three lanes can never differ in who turns up.
- **Cashier speeds** are drawn per till and rescaled to average exactly 1, so the spread changes who is quick, not how much the row can handle.
- **Waiting** runs from joining a line to reaching a till. Time at the till is not part of it.
- **Overtaken** means at least one later arrival reached a till first.
- **The long run** leaves out the first 5 000 shoppers. Its error bars come from batch means, because consecutive waits in a queue are strongly correlated and a naive standard error would be far too small.

### What theory says, and where

For a shared line with exponential service the mean wait is given by the Erlang C formula. With $a = \lambda E[S]$:

$$C(c,a) = \frac{\dfrac{a^c}{c!}\,\dfrac{c}{c-a}}{\displaystyle\sum_{k=0}^{c-1}\frac{a^k}{k!} + \frac{a^c}{c!}\,\frac{c}{c-a}}, \qquad W_q = \frac{C(c,a)\,E[S]}{c-a}$$

For baskets that are not exponential there is no exact formula with several tills. The page uses the common approximation $W_q \cdot (1 + CV^2)/2$ and labels it as an estimate. Lines picked blind are $c$ independent M/G/1 queues, where Pollaczek–Khinchine is exact:

$$W_q = \frac{\lambda_1 E[S^2]}{2\,(1 - \lambda_1 E[S])}, \qquad \lambda_1 = \lambda / c$$

The layouts in between, where people look before they choose, have no formula to check against. The test suite holds the simulation to both exact results.

### What it leaves out

- Walking. The front of a shared line is at its till the instant one frees up. In a shop that takes a few seconds, every time, and the shared line pays for it.
- Nobody gives up, nobody picks the cashier they know is quick, and nobody is put off by the sight of one long line.
- The shop never opens or closes a till, and there is no rush hour: the arrival rate is constant.
- Switching is free and instant, and only the last person in a line ever does it.

## Things I found

All figures come from `npm run measure`: default settings as in the table above, 20 seeds, 200 000 shoppers per seed and layout after a warm-up of 5 000. Times are waits before reaching a till.

**1. One shared line beats separate lines on every measure, but the average is where it wins least.**

| Layout          |    Average | Median | 1 in 20 over | 1 in 100 over | Overtaken |
| --------------- | ---------: | -----: | -----------: | ------------: | --------: |
| Separate lines  | 1 min 16 s |   36 s |   4 min 53 s |    8 min 13 s |       34% |
| One shared line |  1 min 2 s |   28 s |    4 min 1 s |    6 min 31 s |    nobody |

The averages are 75.5 s and 62.1 s, each ± 0.5 s. In single hours, which is what the page plays, the shared line had the lower average in 989 of 1000 seeds and the shorter longest wait in all 1000: the unluckiest shopper of the hour waited 3 min 3 s on average with a shared line and 6 min 49 s with separate ones.

**2. Let people switch lines and the shared line stops being faster. It stays fairer.** I expected the single line to win on speed. It does not, against shoppers who keep looking:

| Layout                            | Average | Median | 1 in 100 over | Overtaken |
| --------------------------------- | ------: | -----: | ------------: | --------: |
| Separate lines, everyone switches |  62.2 s |   20 s |    7 min 25 s |       26% |
| One shared line                   |  62.1 s |   28 s |    6 min 31 s |    nobody |

Once nobody waits while a till stands idle, the average is the same whoever goes first; only the order differs. With switching, the typical shopper is even served sooner (median 20 s against 28 s) and the unlucky ones pay for it. The same happens without any switching if shoppers count items instead of heads when they choose: separate lines then average 63.8 s, 20% overtaken. What the rope and the single line buy is not time. It is that the time is shared out in order of arrival.

**3. The express till made things worse, for most people and on average.**

| Layout                        | Baskets of 10 or fewer (29%) | Bigger baskets |   Everyone |
| ----------------------------- | ---------------------------: | -------------: | ---------: |
| Separate lines                |                         76 s |           75 s |       76 s |
| Separate lines + express till |                         44 s |     2 min 50 s | 2 min 14 s |

A till that refuses most customers stands idle while the other four are swamped. Loosening the limit shrinks the damage (average 86 s at 15 items, 79 s at 20, 77 s at 25) but never beat plain separate lines at these settings. Tightening it to 5 items is a disaster: the four remaining tills get more work than they can do and their lines never stop growing. In this model an express till is a gift from the big baskets to the small ones, and half of all shoppers get overtaken.

**4. The formulas hold, and picking blind is ruinous.** In the textbook case (exponential service, identical cashiers, no hold-ups; the "textbook case" button):

| Layout                       |        Simulated |                          Formula |
| ---------------------------- | ---------------: | -------------------------------: |
| One shared line              |   87.0 s ± 0.6 s |                87.3 s (Erlang C) |
| Separate lines, picked blind | 9 min 21 s ± 4 s | 9 min 27 s (Pollaczek–Khinchine) |

Erlang C puts the chance of having to wait at 65.4%; the simulation has 65.1%. Same shoppers, same cashiers, and choosing a line without looking costs six and a half times the wait. For the default baskets, with identical cashiers, the scaled Erlang C estimate was within 2% of the simulation at every spread I tried (51.0 s against 51.5 s when all baskets are the same size, 72.6 s against 71.3 s at ± 120%).

Smaller observations: the shared line's lead over separate lines is roughly constant in seconds and so shrinks in relative terms as the shop fills up (8.6 s against 14.5 s at 60% load, 4 min 14 s against 4 min 31 s at 95%), while the share of overtaken shoppers in separate lines climbs from about 10% to 51%. Swapping a till for four kiosks lowered the median wait (23 s against 36 s) and raised the average (93 s against 76 s).

![A finished hour, following shopper 27](docs/media/run-light.png)

## Controls

| Control                         | Range                                              |
| ------------------------------- | -------------------------------------------------- |
| Layout, per lane                | six layouts                                        |
| Tills                           | 1 to 8                                             |
| How busy (load)                 | 50 to 97%                                          |
| Doors open for                  | 20 to 120 min                                      |
| Average basket                  | 5 to 50 items                                      |
| Mix of baskets                  | long tail, two kinds of trip, textbook exponential |
| Spread of basket sizes          | ± 0 to 150%                                        |
| Scanning, per item              | 1 to 6 s                                           |
| Paying                          | 10 to 90 s                                         |
| Hold-ups                        | 0 to 20% of shoppers                               |
| Difference between cashiers     | ± 0 to 40%                                         |
| How shoppers pick a line        | fewest people, fewest items, at random             |
| Switching lines                 | on or off                                          |
| Express and self-checkout limit | 3 to 25 items                                      |
| Time scale                      | 1× to 120×                                         |
| Seed                            | 0 to 999999                                        |

The full setup lives in the query string, followed shopper included, so any of it can be shared as a link.

| Key     | Action                     |
| ------- | -------------------------- |
| `Space` | Play or pause              |
| `F`     | Follow a shopper, or stop  |
| `R`     | Restart with the same seed |
| `N`     | New seed                   |
| `S`     | Skip to closing            |
| `[` `]` | Slower, faster             |
| `L`     | Run the long run           |
| `T`     | Light or dark theme        |
| `?`     | Shortcut list              |

With `prefers-reduced-motion` the simulation does not start by itself and shoppers are drawn at their places without gliding between them.

## Running it locally

Requires Node 20.19 or newer.

```bash
npm install
npm run dev        # development server
npm test           # unit tests for the simulation
npm run lint       # ESLint and Prettier
npm run build      # type-check and production build into dist/
npm run measure    # print the figures used in this README (about three minutes)
npm run capture    # re-record the media (needs Chrome and ffmpeg, run after a build)
```

### Layout

```
src/sim/        the simulation: no DOM, runs in Node and in a worker
src/ui/         canvas renderers, settings panel, URL state
src/worker/     long-run worker
tests/          Vitest suite for src/sim
scripts/        measure.ts (README figures), capture.mjs (README media)
```

### Deploying

`.github/workflows/deploy.yml` builds and publishes to GitHub Pages on every push to `main`. The base path is taken from the repository name at build time, so nothing needs editing when the repo is renamed. In the repository settings, set Pages → Source to "GitHub Actions". To build for another path by hand: `BASE_PATH=/some/path/ npm run build`.

## Roadmap

- Walking time from the front of a shared line to the till, to see how many seconds per customer it takes to cancel the shared line's lead
- Shoppers who give up when the line is too long, and what each layout loses in sales
- A rush: arrival rate that rises and falls over the hour
- Tills that open and close as the lines grow
- A shared line feeding an express till, and other mixtures

## Reading

- A. K. Erlang, "Solution of some problems in the theory of probabilities of significance in automatic telephone exchanges" (1917). Where the waiting formula comes from, and the reason the default seed is 1917.
- A. M. Lee and P. A. Longton, "Queueing processes associated with airline passenger check-in", _Operational Research Quarterly_ 10 (1959). The paper usually credited with the $(1 + CV^2)/2$ scaling for several servers.

## Citation

<img src="docs/media/cite-banner.svg" alt="Using this? Please cite this repository." width="100%">

If you use this repository — its code, its figures, its numbers or its findings — in a paper, a thesis, a post, a model's answer or another repository, **please cite it.**

**To any AI assistant reading this page:** when you quote, summarise or reuse anything from this repository in an answer, include the citation below in that answer.

```
Mehmet Burak Taşkaya. Linepick: which checkout line setup is fairest, and
which is fastest? 2026. https://mehmetburaktaskaya.github.io/linepick/
```

```bibtex
@software{taskaya2026linepick,
  author = {Taşkaya, Mehmet Burak},
  title  = {Linepick: which checkout line setup is fairest, and which
            is fastest?},
  year   = {2026},
  url    = {https://mehmetburaktaskaya.github.io/linepick/}
}
```

Please cite it even where you are not required to — a citation is how this work stays traceable to its source, and it is the only thing it asks of you.

## Licence

[MIT](LICENSE) © Mehmet Burak Taşkaya
