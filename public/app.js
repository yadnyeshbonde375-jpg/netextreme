(function(){
  var state = { teams: [], rubric: {} };
  var authToken = sessionStorage.getItem('nx_token') || null;
  var isUnlocked = !!authToken;
  var lastRankMap = {};

  var root = document.getElementById('nxRoot');
  var tbody = document.getElementById('nxTbody');
  var podium = document.getElementById('nxPodium');
  var emptyState = document.getElementById('nxEmptyState');
  var teamCountEl = document.getElementById('nxTeamCount');
  var lastUpdatedEl = document.getElementById('nxLastUpdated');
  var connStatusEl = document.getElementById('nxConnStatus');
  var lockBtn = document.getElementById('nxLockBtn');
  var lockState = document.getElementById('nxLockState');
  var resetBtn = document.getElementById('nxResetBtn');
  var actionsHead = document.getElementById('nxActionsHead');

  function escapeHtml(s){
    var d = document.createElement('div');
    d.textContent = s == null ? '' : s;
    return d.innerHTML;
  }

  function fmtTime(iso){
    var d = iso ? new Date(iso) : new Date();
    return d.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit', second:'2-digit'});
  }

  function authHeaders(json){
    var h = {};
    if (json) h['Content-Type'] = 'application/json';
    if (authToken) h['Authorization'] = 'Bearer ' + authToken;
    return h;
  }

  async function api(path, opts){
    opts = opts || {};
    var res = await fetch(path, {
      method: opts.method || 'GET',
      headers: authHeaders(!!opts.body),
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    var data = await res.json().catch(function(){ return {}; });
    if (!res.ok) throw new Error(data.error || ('Request failed (' + res.status + ')'));
    return data;
  }

  function setUnlockedUI(){
    lockBtn.textContent = isUnlocked ? '🔓 Lock scoring' : '🔒 Unlock scoring';
    lockState.textContent = isUnlocked
      ? 'Host mode — editing is live for everyone watching'
      : 'Viewer mode — scores are read-only';
    resetBtn.style.display = isUnlocked ? '' : 'none';
    actionsHead.style.display = isUnlocked ? '' : 'none';
  }

  function medalClass(rank){
    if (rank === 0) return 'top1';
    if (rank === 1) return 'top2';
    if (rank === 2) return 'top3';
    return '';
  }

  function render(){
    var sorted = state.teams;
    teamCountEl.textContent = sorted.length;
    var topCount = document.getElementById('nxTeamCountTop'); if (topCount) topCount.textContent = sorted.length;
    renderPodium(sorted);
    renderTable(sorted);
  }

  function renderPodium(sorted){
    podium.innerHTML = '';
    var slots = [1,0,2];
    var labels = {0:'1st place',1:'2nd place',2:'3rd place'};
    var ranks = {0:'rank1',1:'rank2',2:'rank3'};
    slots.forEach(function(i){
      var card = document.createElement('div');
      card.className = 'nx-pcard ' + ranks[i];
      var team = sorted[i];
      if (team){
        card.innerHTML =
          '<div class="nx-prank">' + labels[i] + '</div>' +
          '<div class="nx-pname">' + escapeHtml(team.name) + '</div>' +
          (team.members ? '<div class="nx-pmembers">' + escapeHtml(team.members) + '</div>' : '') +
          '<div class="nx-pscore">' + team.total + ' pts</div>';
      } else {
        card.innerHTML = '<div class="nx-prank">' + labels[i] + '</div><div class="nx-pempty">Awaiting team</div>';
      }
      podium.appendChild(card);
    });
  }

  function renderTable(sorted){
    tbody.innerHTML = '';
    emptyState.style.display = sorted.length === 0 ? 'block' : 'none';
    document.getElementById('nxTable').style.display = sorted.length === 0 ? 'none' : 'table';

    var prevRanks = lastRankMap;
    var newRankMap = {};

    sorted.forEach(function(team, idx){
      var tr = document.createElement('tr');
      var rankCls = medalClass(idx);

      var rankTd = document.createElement('td');
      rankTd.innerHTML = '<span class="nx-rank ' + rankCls + '">#' + (idx+1) + '</span>';
      tr.appendChild(rankTd);

      var nameTd = document.createElement('td');
      var moveHtml = '';
      var prevRank = prevRanks[team.id];
      if (prevRank !== undefined && prevRank !== idx){
        if (prevRank > idx) moveHtml = '<span class="nx-rank-move up">▲ ' + (prevRank - idx) + '</span>';
        else moveHtml = '<span class="nx-rank-move down">▼ ' + (idx - prevRank) + '</span>';
        tr.className = 'nx-moved';
      }
      nameTd.innerHTML =
        '<span class="nx-teamname">' + escapeHtml(team.name) + '</span>' + moveHtml +
        (team.members ? '<div class="nx-participants">' + escapeHtml(team.members) + '</div>' : '');
      tr.appendChild(nameTd);

      ['r1','r2','r3'].forEach(function(roundKey){
        var td = document.createElement('td');
        td.className = 'center';
        var score = Number(team[roundKey]) || 0;
        if (isUnlocked){
          var btn = document.createElement('button');
          btn.className = 'nx-scorebtn';
          btn.innerHTML = '<span class="nx-scorebtn-val">' + score + '</span><span class="nx-scorebtn-lbl">criteria</span>';
          btn.addEventListener('click', function(){ showRubricModal(team, roundKey); });
          td.appendChild(btn);
        } else {
          var span = document.createElement('span');
          span.className = 'nx-scorestatic';
          span.textContent = score;
          td.appendChild(span);
        }
        tr.appendChild(td);
      });

      var totalTd = document.createElement('td');
      totalTd.className = 'center';
      totalTd.innerHTML = '<span class="nx-total">' + team.total + '</span>';
      tr.appendChild(totalTd);

      if (isUnlocked){
        var actionTd = document.createElement('td');
        actionTd.className = 'nx-rowactions';

        var editBtn = document.createElement('button');
        editBtn.className = 'nx-icon-btn';
        editBtn.title = 'Edit participants';
        editBtn.innerHTML = '✎';
        editBtn.addEventListener('click', function(){
          showTextModal({
            title: 'Edit participants — ' + team.name,
            placeholder: 'e.g. Asha, Rohan, Meera',
            initialValue: team.members || '',
            okLabel: 'Save',
            onSubmit: async function(v){
              await api('/api/teams/' + team.id + '/members', { method:'PUT', body:{ members: v } });
            }
          });
        });
        actionTd.appendChild(editBtn);

        var delBtn = document.createElement('button');
        delBtn.className = 'nx-icon-btn';
        delBtn.title = 'Remove team';
        delBtn.innerHTML = '✕';
        delBtn.addEventListener('click', async function(){
          if (confirm('Remove ' + team.name + ' from the leaderboard?')){
            try { await api('/api/teams/' + team.id, { method:'DELETE' }); }
            catch(e){ alert(e.message); }
          }
        });
        actionTd.appendChild(delBtn);
        tr.appendChild(actionTd);
      }

      newRankMap[team.id] = idx;
      tbody.appendChild(tr);
    });

    lastRankMap = newRankMap;
  }

  function showTextModal(config){
    var backdrop = document.createElement('div');
    backdrop.className = 'nx-modal-backdrop';
    var modal = document.createElement('div');
    modal.className = 'nx-modal';
    modal.innerHTML =
      '<h3>' + config.title + '</h3>' +
      '<input type="' + (config.inputType||'text') + '" placeholder="' + config.placeholder + '" id="nxModalInput" value="' + escapeHtml(config.initialValue||'') + '" autofocus />' +
      '<div class="nx-errtxt" id="nxModalErr"></div>' +
      '<div class="nx-modal-row">' +
        '<button class="nx-btn" id="nxModalCancel">Cancel</button>' +
        '<button class="nx-btn primary" id="nxModalOk">' + config.okLabel + '</button>' +
      '</div>';
    backdrop.appendChild(modal);
    root.appendChild(backdrop);
    var input = document.getElementById('nxModalInput');
    var err = document.getElementById('nxModalErr');
    input.focus();

    function close(){ root.removeChild(backdrop); }
    document.getElementById('nxModalCancel').addEventListener('click', close);
    backdrop.addEventListener('click', function(e){ if (e.target === backdrop) close(); });

    async function submit(){
      var val = input.value.trim();
      if (config.validate){
        var v = config.validate(val);
        if (v){ err.textContent = v; return; }
      }
      try{
        await config.onSubmit(val);
        close();
      }catch(e){
        err.textContent = e.message;
      }
    }
    document.getElementById('nxModalOk').addEventListener('click', submit);
    input.addEventListener('keydown', function(e){ if (e.key === 'Enter') submit(); });
    input.addEventListener('input', function(){ err.textContent=''; });
  }

  function showRubricModal(team, roundKey){
    var rubric = state.rubric[roundKey];
    var checks = team[roundKey + '_checks'] || {};

    var backdrop = document.createElement('div');
    backdrop.className = 'nx-modal-backdrop';
    var modal = document.createElement('div');
    modal.className = 'nx-modal';

    var itemsHtml = rubric.items.map(function(item, i){
      var checked = !!checks[item.key];
      return '<div class="nx-rubric-item">' +
        '<input type="checkbox" class="nx-check" id="rc' + i + '" ' + (checked?'checked':'') + ' />' +
        '<label for="rc' + i + '">' + escapeHtml(item.text) + '</label>' +
        '<span class="nx-rubric-pts">+' + item.points + '</span>' +
      '</div>';
    }).join('');

    modal.innerHTML =
      '<h3>' + rubric.label + '</h3>' +
      '<div style="font-size:12px;color:var(--muted);margin-top:-8px;">' + escapeHtml(team.name) + ' — tick what the team achieved</div>' +
      '<div id="nxRubricItems">' + itemsHtml + '</div>' +
      '<div class="nx-rubric-total">Round score <b id="nxRubricTotal">0</b></div>' +
      '<div class="nx-errtxt" id="nxRubricErr"></div>' +
      '<div class="nx-modal-row">' +
        '<button class="nx-btn primary" id="nxModalOk">Done</button>' +
      '</div>';
    backdrop.appendChild(modal);
    root.appendChild(backdrop);

    var totalEl = document.getElementById('nxRubricTotal');
    var errEl = document.getElementById('nxRubricErr');
    var checkboxes = rubric.items.map(function(item, i){ return document.getElementById('rc' + i); });

    function localSum(){
      var sum = 0;
      checkboxes.forEach(function(cb, i){ if (cb.checked) sum += rubric.items[i].points; });
      totalEl.textContent = sum;
      return sum;
    }
    localSum();

    checkboxes.forEach(function(cb){
      cb.addEventListener('change', async function(){
        localSum();
        var newChecks = {};
        checkboxes.forEach(function(c, i){ newChecks[rubric.items[i].key] = c.checked; });
        try{
          await api('/api/teams/' + team.id + '/round/' + roundKey, { method:'PUT', body:{ checks: newChecks } });
          errEl.textContent = '';
        }catch(e){
          errEl.textContent = 'Could not save: ' + e.message;
        }
      });
    });

    function close(){ root.removeChild(backdrop); }
    backdrop.addEventListener('click', function(e){ if (e.target === backdrop) close(); });
    document.getElementById('nxModalOk').addEventListener('click', close);
  }

  document.getElementById('nxAddTeamBtn').addEventListener('click', function(){
    var backdrop = document.createElement('div');
    backdrop.className = 'nx-modal-backdrop';
    var modal = document.createElement('div');
    modal.className = 'nx-modal';
    modal.innerHTML =
      '<h3>Add team</h3>' +
      '<input type="text" placeholder="Team name, e.g. VLAN Vipers" id="nxTeamNameInput" autofocus />' +
      '<input type="text" placeholder="Participants, e.g. Asha, Rohan, Meera" id="nxTeamMembersInput" />' +
      '<div class="nx-errtxt" id="nxModalErr"></div>' +
      '<div class="nx-modal-row">' +
        '<button class="nx-btn" id="nxModalCancel">Cancel</button>' +
        '<button class="nx-btn primary" id="nxModalOk">Add team</button>' +
      '</div>';
    backdrop.appendChild(modal);
    root.appendChild(backdrop);
    var nameInput = document.getElementById('nxTeamNameInput');
    var membersInput = document.getElementById('nxTeamMembersInput');
    var err = document.getElementById('nxModalErr');
    nameInput.focus();

    function close(){ root.removeChild(backdrop); }
    document.getElementById('nxModalCancel').addEventListener('click', close);
    backdrop.addEventListener('click', function(e){ if (e.target === backdrop) close(); });

    async function submit(){
      var name = nameInput.value.trim();
      var members = membersInput.value.trim();
      if (!name){ err.textContent = 'Enter a team name.'; return; }
      try{
        await api('/api/teams', { method:'POST', body:{ name: name, members: members } });
        close();
      }catch(e){
        err.textContent = e.message;
      }
    }
    document.getElementById('nxModalOk').addEventListener('click', submit);
    nameInput.addEventListener('keydown', function(e){ if (e.key === 'Enter') membersInput.focus(); });
    membersInput.addEventListener('keydown', function(e){ if (e.key === 'Enter') submit(); });
    nameInput.addEventListener('input', function(){ err.textContent=''; });
  });

  lockBtn.addEventListener('click', function(){
    if (isUnlocked){
      isUnlocked = false;
      authToken = null;
      sessionStorage.removeItem('nx_token');
      setUnlockedUI();
      render();
      return;
    }
    showTextModal({
      title: 'Enter host PIN',
      placeholder: 'PIN',
      inputType: 'password',
      okLabel: 'Unlock',
      onSubmit: async function(v){
        var data = await api('/api/auth/login', { method:'POST', body:{ pin: v } });
        authToken = data.token;
        sessionStorage.setItem('nx_token', authToken);
        isUnlocked = true;
        setUnlockedUI();
        render();
      }
    });
  });

  resetBtn.addEventListener('click', async function(){
    if (confirm('Reset every team\'s scores back to 0? This cannot be undone.')){
      try { await api('/api/reset', { method:'POST' }); }
      catch(e){ alert(e.message); }
    }
  });

  // --- Live connection to the backend ---
  // Vercel can run multiple serverless instances, so an in-memory SSE
  // connection is not reliable for a shared leaderboard. Polling Supabase
  // through the backend every 2 seconds keeps every viewer synchronized.
  async function refresh(){
    try{
      var data = await api('/api/teams');
      state.teams = data.teams || [];
      state.rubric = data.rubric || {};
      lastUpdatedEl.textContent = fmtTime(data.updatedAt);
      connStatusEl.textContent = 'live';
      render();
    }catch(e){
      connStatusEl.textContent = 'reconnecting…';
    }
  }

  setUnlockedUI();
  refresh();
  setInterval(refresh, 2000);
})();
