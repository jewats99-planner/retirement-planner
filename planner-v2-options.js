window.addEventListener('DOMContentLoaded', () => {
  const fields = [...document.querySelectorAll('.input-row input, .input-row select, #runSimCount')];
  const key = 'retirement-planner.v2.inputs';
  const ready = $('simStatus').textContent;
  let pending, latest, previous, original, lastSuccessful;

  for (const button of document.querySelectorAll('.introHeadings button')) {
    button.onclick = () => {
      const content = $(button.getAttribute('aria-controls'));
      content.hidden = !content.hidden;
      button.setAttribute('aria-expanded', String(!content.hidden));
    };
  }

  $('viewComparison').onclick = () => {
    App.sections.open('row-dash');
    const target = $('comparison');
    const header = document.querySelector('header');
    const offset = getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0;
    target.focus({preventScroll: true});
    window.scrollBy(0, target.getBoundingClientRect().top - offset - 12);
  };

  for (const field of fields) {
    const label = field.parentNode.querySelector('label');
    label.htmlFor = field.id;
    const tip = field.parentNode.querySelector('.tip');
    if (!tip) continue;
    tip.tabIndex = 0;
    tip.setAttribute('role', 'button');
    tip.setAttribute('aria-label', label.textContent + '. ' + tip.dataset.tip);
    tip.onclick = () => {
      tip.focus();
      tip.classList.toggle('shown');
    };
    tip.onblur = () => tip.classList.remove('shown');
    tip.onkeydown = e => {
      if (e.key === 'Escape') tip.blur();
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        tip.click();
      }
    };
  }

  function read(defaults = false) {
    return Object.fromEntries(fields.map(f => {
      let value = defaults ? f.defaultValue : f.value;
      if (f.type === 'checkbox') value = defaults ? f.defaultChecked : f.checked;
      if (defaults && f.options) value = ([...f.options].find(o => o.defaultSelected) || f.options[0]).value;
      return [f.id, value];
    }));
  }

  function apply(values) {
    for (const f of fields) {
      if (f.type === 'checkbox') f.checked = values[f.id];
      else f.value = values[f.id];
    }
    $('transferStatus').hidden = true;
    checkResults();
  }

  function changed(a, b) {
    return fields.filter(f => {
      const x = a[f.id], y = b[f.id];
      return x !== y && !(f.type === 'number' && x && y && Number(x) === Number(y));
    });
  }

  function checkResults() {
    $('stale').hidden = !latest || !changed(latest.values, read()).length;
  }
  document.addEventListener('input', checkResults);
  document.addEventListener('change', checkResults);
  window.addEventListener('pageshow', checkResults);
  // Capture before the existing click handler starts the worker. Only commit on success.
  $('runBtn').addEventListener('click', () => { pending = read(); }, true);
  App.options = {
    completed(result) {
      // Reset clears the dashboard but keeps the last successful reference.
      previous = lastSuccessful;
      latest = {values: pending, result, number: (previous?.number ?? 0) + 1};
      if (!previous) original = latest;
      lastSuccessful = latest;
      checkResults();
      compare();
    }
  };

  $('resetInputs').onclick = () => {
    if (!confirm('Restore defaults and clear displayed results? Your baseline and saved inputs will be kept.')) return;
    App.sim.stopWorker();
    App.sim.resetUi(ready);
    pending = latest = App.state.simResults = null;
    $('comparePrompt').hidden = true;
    apply(read(true));
    App.charts.destroy();
    document.querySelector('#yearTable tbody').replaceChildren();
    $('resultsCard').style.display = $('reportActionsCard').style.display = $('simProgress').style.display = 'none';
    $('simProgressFill').style.width = '0';
    $('compareRows').replaceChildren();
    App.sections.syncToggle();
  };

  function valid(f, v) {
    if (f.type === 'checkbox') return typeof v === 'boolean';
    if (f.options) return [...f.options].some(o => o.value === v);
    return typeof v === 'string' && (v === '' || /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v) && Number.isFinite(+v));
  }

  function storage(action) {
    const status = $('storageStatus');
    try {
      const data = localStorage.getItem(key);
      if (action === 'save') {
        if (data !== null && !confirm('Replace the saved inputs on this device?')) return;
        localStorage.setItem(key, JSON.stringify(read()));
        status.textContent = 'Inputs saved in this browser.';
      } else if (data === null) {
        status.textContent = 'No saved inputs in this browser.';
      } else if (action === 'delete') {
        if (!confirm('Delete the saved inputs from this browser?')) return;
        localStorage.removeItem(key);
        status.textContent = 'Saved inputs deleted.';
      } else {
        const values = JSON.parse(data);
        if (!fields.every(f => valid(f, values[f.id]))) throw new Error();
        if (!confirm('Replace current inputs with the saved values?')) return;
        apply(values);
        status.textContent = 'Saved inputs restored.';
      }
    } catch {
      status.textContent = 'Unable to ' + action + ' inputs. Check browser storage permissions or saved data.';
    }
  }
  for (const action of ['save', 'restore', 'delete']) {
    $(action + 'Inputs').onclick = () => storage(action);
  }

  $('compareMode').onchange = compare;
  $('saveBase').onclick = () => {
    if (original && !confirm('Replace your baseline with the last completed run?')) return;
    original = latest;
    compare();
  };
  $('clearBase').onclick = () => {
    if (!confirm('Clear the comparison baseline?')) return;
    original = null;
    compare();
  };

  const metrics = [
    ['succ', s => s.successPct, 1],
    ['withdrawRate', s => s.initialWithdrawalPct, 2],
    ['dashBal', s => s.portAtRet],
    ['med', s => s.p50.at(-1)],
    ['dashDD', s => s.worstDrawdownPct, 1],
    ['dashFail', s => s.failAge],
    ['dashSpend', s => s.adjFirstYearSpend],
    ['dashHealth', s => s.healthAtRet]
  ];

  function display(f, value) {
    if (f.options) return [...f.options].find(o => o.value === value).text;
    if (f.type === 'checkbox') return value ? 'Yes' : 'No';
    return value || 'Blank';
  }

  function showPrompt(fixed, baseline, paired) {
    let title, text;
    if (!baseline) {
      title = 'Your original baseline is cleared.';
      text = 'Save the current run as a baseline or switch to Compare to Previous Run.';
    } else if (paired) {
      title = 'Your side-by-side comparison is ready.';
      text = 'See how Run ' + latest.number + ' compares with ' +
        (fixed ? 'your saved baseline' : 'the previous run') + ' (Run ' + baseline.number + ').';
    } else if (latest.number === 1) {
      title = 'Want to see how changes affect your retirement?';
      text = 'Your baseline has been established. Change one or more retirement assumptions and run the simulation again to compare your results side by side.';
    } else {
      title = 'Run ' + latest.number + ' is your saved baseline.';
      text = 'Change an assumption and run again to compare with this baseline.';
    }
    $('promptTitle').textContent = title;
    $('promptText').textContent = text;
    $('comparePrompt').hidden = false;
  }

  function compare() {
    const rows = $('compareRows');
    rows.replaceChildren();
    const fixed = $('compareMode').value === 'original';
    const baseline = fixed ? original : previous || latest;
    const paired = baseline && baseline !== latest;
    showPrompt(fixed, baseline, paired);
    $('fixedActions').hidden = !fixed;
    $('clearBase').hidden = !original;
    $('saveBase').textContent = original ? 'Replace Baseline' : 'Save as Baseline';
    $('saveBase').disabled = original === latest;
    $('sampling').hidden = !paired;
    $('runPair').textContent = baseline
      ? 'Baseline: Run ' + baseline.number + ' · Current: Run ' + latest.number
      : 'Current: Run ' + latest.number;
    if (!fixed) {
      $('baselineTitle').textContent = 'Your baseline is established.';
      $('baselineHelp').textContent = (paired ? '' : 'Change one or more assumptions and run the simulation again to see how your retirement estimates change. ') +
        'Each new simulation is compared with your previous simulation.';
    } else if (original) {
      $('baselineTitle').textContent = 'Your original baseline is retained.';
      $('baselineHelp').textContent = 'Each new simulation will be compared with your saved baseline until you replace or clear it.';
    } else {
      $('baselineTitle').textContent = 'Your original baseline is cleared.';
      $('baselineHelp').textContent = 'Save the current completed run as a baseline to resume comparisons.';
    }
    if (!paired) return;

    function row(...cells) {
      const line = document.createElement('div');
      for (const cell of cells) {
        const span = document.createElement('span');
        span.textContent = cell;
        line.append(span);
      }
      rows.append(line);
    }
    row('Measure', 'Baseline', 'Current', 'Change');
    for (const [id, get, digits] of metrics) {
      const age = id === 'dashFail';
      const format = v => age ? (v ?? 'None') : digits ? App.utils.pct(v, digits) : App.utils.currency(v);
      const round = v => digits ? +v.toFixed(digits) : Math.round(v);
      const a = get(baseline.result), b = get(latest.result);
      const delta = +(round(b) - round(a)).toFixed(digits || 0);
      const amount = age ? Math.abs(delta) + ' yr' : digits ? Math.abs(delta) + ' pp' : App.utils.currency(Math.abs(delta));
      const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
      row($(id).previousElementSibling.textContent, format(a), format(b), a == null || b == null ? '—' : sign + amount);
    }
    const changes = changed(baseline.values, latest.values);
    row(changes.length ? 'Changed assumptions' : 'No assumptions changed');
    for (const f of changes) {
      row(f.labels[0].textContent, display(f, baseline.values[f.id]), display(f, latest.values[f.id]));
    }
  }
});
