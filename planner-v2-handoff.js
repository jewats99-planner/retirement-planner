(() => {
  'use strict';
  const libraryOrigin = 'https://bqlibrary.org';
  const source = window.opener;
  if (!source || new URLSearchParams(window.location.search).get('handoff') !== '1') return;
  history.replaceState(null, '', window.location.pathname + window.location.hash);

  function receive(event) {
    if (event.origin !== libraryOrigin || event.source !== source || event.data?.type !== 'bql-retirement-figures') return;
    const values = event.data.values;
    if (!values || typeof values.healthcareIncluded !== 'boolean') return;
    const {income, spending, socialSecurity, pension, healthcareIncluded} = values;
    const valid = value => Number.isSafeInteger(value) && value >= 0 && value <= 100000000000;
    if (!valid(income) || !valid(spending) || ![socialSecurity, pension].every(value => value === null || valid(value))) return;
    if (socialSecurity + pension > income) return;

    const amounts = {
      i_spend: spending,
      i_ss: socialSecurity || 0,
      i_pension: pension || 0,
      i_otherIncome: income - socialSecurity - pension
    };
    for (const [key, monthlyCents] of Object.entries(amounts)) {
      document.getElementById(key).value = (monthlyCents * 12 / 100).toFixed(2);
    }
    document.getElementById('i_spendIncludesHealth').checked = healthcareIncluded;
    const status = document.getElementById('transferStatus');
    status.hidden = false;
    status.dispatchEvent(new Event('change', {bubbles: true}));
    status.textContent = 'Your monthly spending and income were transferred as annual amounts. Review and edit them under Savings, Spending & Income. Review the healthcare setting and Social Security claiming age before running a scenario.';
    window.removeEventListener('message', receive);
    source.postMessage({type: 'bql-retirement-accepted'}, libraryOrigin);
    window.opener = null;
  }

  window.addEventListener('message', receive);
  source.postMessage({type: 'bql-retirement-ready'}, libraryOrigin);
})();
