# Verify derived values

**Check a derived value against an observable outcome before reporting it as fact. If no check is
possible yet, say it is unvalidated, and keep the label on it wherever it appears.**

**Why:** correct inputs do not make a computed rule right, and a plausible rule produces plausible
output, so nothing in the numbers looks wrong. In an earlier project, a report read
one kind of row as another, and a 0% failure rate went out twice as fact. A simulation produces
nothing but derived values, and a full-scale number reached by proxy is the easiest kind to believe
and the hardest to check.

## How to apply

- **Every reported number names its technique and its validation**, and whether that validation
  passed. A number with no passing validation carries the label "unvalidated at full scale".
- **Validate each proxy technique** side by side with a full-fidelity simulation at the largest scale
  where both fit; the two must agree within a stated tolerance before the proxy's full-scale numbers
  count.
- **Closed-form estimates sit beside simulated values.** A disagreement is a finding to explain, not
  noise to average away.
- **Rare events come from analysis, not from "zero observed".** A permanent-loss probability too small
  to observe comes from exact analysis plus importance sampling.
- **Estimates stay estimates** until a measurement on this machine replaces them: event rates, bytes
  per asset, memory and run time.
- **Claims from outside sources** (papers, library docs, benchmarks elsewhere) are starting hints,
  checked here before use.
- **Say "unvalidated"** in replies and notes for anything not yet checked, rather than quoting it.

Related: [working-together.md](working-together.md), [tests.md](tests.md).
