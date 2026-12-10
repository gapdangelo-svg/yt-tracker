(() => {
  const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

  const state = {
    raw: null,
    videosRaw: null,
    channelKey: null,
    activeTab: 'overview', // 'overview' | 'videos'
    range: '7',            // '7' | '30' | '90' | 'all'
    metric: 'views',       // 'views' | 'subscribers'
    mode: 'daily',         // 'daily' | 'total'
    vFilter: 'all',        // 'all' | 'shorts' | 'long'
    vSort: 'outlier',      // 'outlier' | 'velocity' | 'views' | 'newest' | 'eng'
    chart: null,
    deferredPrompt: null
  };

  const $ = (id) => document.getElementById(id);

  function fmtCompact(n) {
    if (n === null || n === undefined || Number.isNaN(n)) return '—';
    const abs = Math.abs(n);
    if (abs >= 1_000_000) return (n / 1_000_000).toFixed(2).replace(/\.00$/, '') + 'M';
    if (abs >= 10_000) return (n / 1_000).toFixed(1).replace(/\.0$/, '') + 'K';
    return Math.round(n).toLocaleString('th-TH');
  }

  function fmtFull(n) {
    if (n === null || n === undefined || Number.isNaN(n)) return '—';
    return Math.round(n).toLocaleString('th-TH');
  }

  function fmtSigned(n, compact = false) {
    if (n === null || n === undefined || Number.isNaN(n)) return '—';
    const sign = n > 0 ? '+' : '';
    return sign + (compact ? fmtCompact(n) : fmtFull(n));
  }

  function fmtThaiDate(isoDate) {
    const [, m, d] = isoDate.split('-').map(Number);
    return `${d} ${THAI_MONTHS[m - 1]}`;
  }

  function fmtPublished(isoStr) {
    if (!isoStr) return '';
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return '';
    const diffDays = Math.floor((Date.now() - dt.getTime()) / 86_400_000);
    if (diffDays <= 0) return 'วันนี้';
    if (diffDays === 1) return 'เมื่อวาน';
    if (diffDays < 30) return `${diffDays} วันที่แล้ว`;
    return `${dt.getDate()} ${THAI_MONTHS[dt.getMonth()]}`;
  }

  function fmtDuration(sec) {
    if (!sec || sec <= 0) return '';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function fmtUpdatedAt(isoStr) {
    if (!isoStr) return 'อัปเดตล่าสุด: —';
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return `อัปเดตล่าสุด: ${isoStr}`;
    const d = dt.getDate();
    const m = THAI_MONTHS[dt.getMonth()];
    const hh = String(dt.getHours()).padStart(2, '0');
    const mm = String(dt.getMinutes()).padStart(2, '0');
    return `อัปเดตล่าสุด: ${d} ${m} ${hh}:${mm} น.`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function enrichDaily(daily) {
    const sorted = [...daily].sort((a, b) => a.date.localeCompare(b.date));
    return sorted.map((row, idx) => {
      const prev = idx > 0 ? sorted[idx - 1] : null;
      return {
        ...row,
        viewsDelta: prev ? row.views - prev.views : 0,
        subsDelta: prev ? row.subscribers - prev.subscribers : 0,
        hasPrev: Boolean(prev)
      };
    });
  }

  function sliceByRange(rows, range) {
    if (range === 'all') return rows;
    const days = Number(range);
    if (!days || rows.length <= days) return rows;
    return rows.slice(-days);
  }

  function renderChannelSelector() {
    const select = $('channelSelect');
    const overviewSection = $('overviewSection');
    const overviewList = $('overviewList');
    const overviewTotals = $('overviewTotals');
    const channels = state.raw?.channels || {};
    const keys = Object.keys(channels);

    if (keys.length <= 1) {
      select.classList.add('hidden');
      overviewSection.classList.add('hidden');
      return;
    }

    select.innerHTML = '';
    keys.forEach((k) => {
      const ch = channels[k];
      const opt = document.createElement('option');
      opt.value = k;
      opt.textContent = ch.title || ch.label || k;
      if (k === state.channelKey) opt.selected = true;
      select.appendChild(opt);
    });
    select.classList.remove('hidden');

    let totalSubs = 0;
    let totalViews = 0;
    const rowsHtml = keys.map((k) => {
      const ch = channels[k];
      const enriched = enrichDaily(ch.daily || []);
      const latest = enriched[enriched.length - 1];
      const subs = latest ? latest.subscribers : 0;
      const views = latest ? latest.views : 0;
      const videos = latest ? latest.videos : 0;
      const subsDelta = latest && latest.hasPrev ? latest.subsDelta : 0;
      const viewsDelta = latest && latest.hasPrev ? latest.viewsDelta : 0;
      totalSubs += subs;
      totalViews += views;

      const sCls = subsDelta > 0 ? 'up' : subsDelta < 0 ? 'down' : '';
      const vCls = viewsDelta > 0 ? 'up' : viewsDelta < 0 ? 'down' : '';
      const sSub = latest && latest.hasPrev ? `${fmtSigned(subsDelta, true)} ซับ` : 'ซับ';
      const vSub = latest && latest.hasPrev ? `${fmtSigned(viewsDelta, true)} วิว` : 'วิว';
      const activeCls = k === state.channelKey ? 'active' : '';
      const avatar = ch.avatar || './icons/icon.svg';
      const name = escapeHtml(ch.title || ch.label || k);

      return `
        <button class="overview-item ${activeCls}" data-ch="${k}" type="button">
          <div class="overview-left">
            <img class="overview-avatar" src="${avatar}" alt="" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='./icons/icon.svg';" />
            <div style="min-width:0">
              <div class="overview-name">${name}</div>
              <div class="overview-videos">${fmtFull(videos)} คลิป</div>
            </div>
          </div>
          <div class="overview-stats">
            <div class="overview-stat">
              <strong>${fmtCompact(subs)}</strong>
              <span class="${sCls}">${sSub}</span>
            </div>
            <div class="overview-stat">
              <strong>${fmtCompact(views)}</strong>
              <span class="${vCls}">${vSub}</span>
            </div>
          </div>
        </button>
      `;
    }).join('');

    overviewTotals.textContent = `รวม ${fmtCompact(totalSubs)} ซับ · ${fmtCompact(totalViews)} วิว`;
    overviewList.innerHTML = rowsHtml;
    overviewList.querySelectorAll('.overview-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.channelKey = btn.dataset.ch;
        renderChannelSelector();
        render();
      });
    });
    overviewSection.classList.remove('hidden');
  }

  function setDeltaPill(el, value, suffix = 'วันนี้') {
    el.classList.remove('up', 'down', 'neutral');
    if (value > 0) {
      el.classList.add('up');
      el.textContent = `${fmtSigned(value, true)} ${suffix}`;
    } else if (value < 0) {
      el.classList.add('down');
      el.textContent = `${fmtSigned(value, true)} ${suffix}`;
    } else {
      el.classList.add('neutral');
      el.textContent = `0 ${suffix}`;
    }
  }

  function renderChart(rows) {
    const canvas = $('growthChart');
    if (!canvas || typeof Chart === 'undefined') return;

    const isViews = state.metric === 'views';
    const hasMultipleDays = rows.some((r) => r.hasPrev);
    const isDaily = state.mode === 'daily' && hasMultipleDays;
    const color = isViews ? '#ff3b5c' : '#38bdf8';
    const colorSoft = isViews ? 'rgba(255, 59, 92, 0.25)' : 'rgba(56, 189, 248, 0.25)';
    const colorFade = isViews ? 'rgba(255, 59, 92, 0.0)' : 'rgba(56, 189, 248, 0.0)';

    const plotRows = isDaily ? rows.filter((r) => r.hasPrev) : rows;
    const labels = plotRows.map((r) => fmtThaiDate(r.date));
    const values = plotRows.map((r) => {
      if (isViews) return isDaily ? r.viewsDelta : r.views;
      return isDaily ? r.subsDelta : r.subscribers;
    });

    const rangeText = state.range === 'all' ? 'ทั้งหมด' : `${state.range} วันล่าสุด`;
    const metricText = isViews ? 'ยอดวิว' : 'ผู้ติดตาม';
    if (isDaily) {
      const sum = values.reduce((a, b) => a + b, 0);
      $('chartSummaryLabel').textContent = `${metricText}เพิ่มรวม (${rangeText})`;
      $('chartSummaryValue').textContent = fmtSigned(sum);
    } else {
      const latest = values.length ? values[values.length - 1] : 0;
      $('chartSummaryLabel').textContent = `${metricText}สะสมล่าสุด`;
      $('chartSummaryValue').textContent = fmtFull(latest);
    }

    if (state.chart) {
      state.chart.destroy();
    }

    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 210);
    gradient.addColorStop(0, colorSoft);
    gradient.addColorStop(1, colorFade);

    state.chart = new Chart(ctx, {
      type: isDaily ? 'bar' : 'line',
      data: {
        labels,
        datasets: [
          {
            label: isDaily ? `${metricText}เพิ่ม/วัน` : `${metricText}รวม`,
            data: values,
            backgroundColor: isDaily ? color : gradient,
            borderColor: color,
            borderWidth: isDaily ? 0 : 2.5,
            borderRadius: isDaily ? 6 : 0,
            maxBarThickness: 28,
            fill: !isDaily,
            tension: 0.32,
            pointRadius: plotRows.length > 20 ? 0 : 3.5,
            pointHoverRadius: 5,
            pointBackgroundColor: color
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#191f2e',
            titleColor: '#f3f6fc',
            bodyColor: '#f3f6fc',
            borderColor: 'rgba(255,255,255,0.12)',
            borderWidth: 1,
            padding: 10,
            displayColors: false,
            callbacks: {
              label: (item) => {
                const val = item.parsed.y;
                return isDaily
                  ? `${metricText}: ${fmtSigned(val)}`
                  : `${metricText}: ${fmtFull(val)}`;
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#8b95a8', font: { size: 11 }, maxTicksLimit: 6 }
          },
          y: {
            beginAtZero: isDaily,
            grid: { color: 'rgba(255,255,255,0.06)' },
            border: { display: false },
            ticks: {
              color: '#8b95a8',
              font: { size: 11 },
              maxTicksLimit: 5,
              callback: (v) => fmtCompact(v)
            }
          }
        }
      }
    });
  }

  function renderDailyList(rows) {
    const container = $('dailyList');
    $('historyCount').textContent = `${rows.length} วัน`;

    if (!rows.length) {
      container.innerHTML = '<div class="empty-state">ยังไม่มีข้อมูลรายวัน</div>';
      return;
    }

    const reversed = [...rows].reverse();
    const header = `
      <div class="daily-header">
        <span>วันที่</span>
        <span>ยอดวิว (+/วัน)</span>
        <span>ผู้ติดตาม (+/วัน)</span>
      </div>
    `;

    const itemsHtml = reversed.map((r) => {
      const vCls = !r.hasPrev || r.viewsDelta === 0 ? 'flat' : r.viewsDelta > 0 ? 'up' : 'down';
      const sCls = !r.hasPrev || r.subsDelta === 0 ? 'flat' : r.subsDelta > 0 ? 'up' : 'down';
      const vDeltaStr = r.hasPrev ? fmtSigned(r.viewsDelta) : 'วันแรก';
      const sDeltaStr = r.hasPrev ? fmtSigned(r.subsDelta) : 'วันแรก';

      return `
        <div class="daily-row">
          <div class="daily-date">${fmtThaiDate(r.date)}</div>
          <div class="daily-col">
            <span class="daily-main">${fmtCompact(r.views)}</span>
            <span class="daily-delta ${vCls}">${vDeltaStr}</span>
          </div>
          <div class="daily-col">
            <span class="daily-main">${fmtCompact(r.subscribers)}</span>
            <span class="daily-delta ${sCls}">${sDeltaStr}</span>
          </div>
        </div>
      `;
    }).join('');

    container.innerHTML = header + itemsHtml;
  }

  function renderVideosTab(ch, latest) {
    const vData = state.videosRaw?.channels?.[state.channelKey];
    const listEl = $('videoList');

    if (!vData || !Array.isArray(vData.videos) || vData.videos.length === 0) {
      $('insAvgPerVideo').textContent = '—';
      $('insOutlierCount').textContent = '—';
      $('insSubPerK').textContent = '—';
      $('insFormatSplit').textContent = '—';
      $('videoCount').textContent = '0 คลิป';
      listEl.innerHTML = '<div class="empty-state">ยังไม่มีข้อมูลวิเคราะห์คลิป (รอระบบดึงข้อมูลรอบถัดไป)</div>';
      return;
    }

    const allVids = vData.videos;
    const avgViews = vData.avgViews || 0;
    const outliers = allVids.filter((v) => (v.outlier || 0) >= 2.0);
    const subPerK = latest && latest.views > 0 ? (latest.subscribers / latest.views) * 1000 : 0;

    const shorts = allVids.filter((v) => v.isShort);
    const longs = allVids.filter((v) => !v.isShort);
    const avgShorts = shorts.length ? shorts.reduce((a, v) => a + v.views, 0) / shorts.length : 0;
    const avgLongs = longs.length ? longs.reduce((a, v) => a + v.views, 0) / longs.length : 0;

    $('insAvgPerVideo').textContent = fmtCompact(avgViews);
    $('insOutlierCount').textContent = `${outliers.length} คลิป`;
    $('insSubPerK').textContent = `${subPerK.toFixed(1)} ซับ`;
    if (shorts.length && longs.length) {
      $('insFormatSplit').textContent = `${fmtCompact(avgShorts)} / ${fmtCompact(avgLongs)}`;
    } else if (shorts.length) {
      $('insFormatSplit').textContent = `Shorts ${shorts.length}`;
    } else {
      $('insFormatSplit').textContent = `ยาว ${longs.length}`;
    }

    // Filter
    let filtered = allVids;
    if (state.vFilter === 'shorts') filtered = allVids.filter((v) => v.isShort);
    else if (state.vFilter === 'long') filtered = allVids.filter((v) => !v.isShort);

    // Sort
    const sorted = [...filtered].sort((a, b) => {
      switch (state.vSort) {
        case 'velocity':
          return (b.viewsToday || b.viewsPerDay || 0) - (a.viewsToday || a.viewsPerDay || 0);
        case 'views':
          return (b.views || 0) - (a.views || 0);
        case 'newest':
          return (b.publishedAt || '').localeCompare(a.publishedAt || '');
        case 'eng':
          return (b.engRate || 0) - (a.engRate || 0);
        case 'outlier':
        default:
          return (b.outlier || 0) - (a.outlier || 0);
      }
    });

    $('videoListTitle').textContent = `คลิปของ ${ch.title || ch.label || ch.id}`;
    $('videoCount').textContent = `${sorted.length} คลิป`;

    if (!sorted.length) {
      listEl.innerHTML = '<div class="empty-state">ไม่มีคลิปในหมวดที่เลือก</div>';
      return;
    }

    listEl.innerHTML = sorted.map((v) => {
      const isHot = (v.outlier || 0) >= 2.0;
      const isGood = !isHot && (v.outlier || 0) >= 1.4;
      const url = v.isShort
        ? `https://www.youtube.com/shorts/${v.id}`
        : `https://www.youtube.com/watch?v=${v.id}`;
      const badges = [];
      if (isHot) badges.push(`<span class="v-badge hot">🔥 ${v.outlier.toFixed(1)}x ค่าเฉลี่ย</span>`);
      else if (isGood) badges.push(`<span class="v-badge good">✨ ${v.outlier.toFixed(1)}x</span>`);
      if (v.viewsToday > 0) badges.push(`<span class="v-badge vel">+${fmtCompact(v.viewsToday)} วันนี้</span>`);
      else if (v.viewsPerDay >= 50) badges.push(`<span class="v-badge vel">⚡ ${fmtCompact(v.viewsPerDay)}/วัน</span>`);

      return `
        <a class="video-item ${isHot ? 'is-outlier' : ''}" href="${url}" target="_blank" rel="noopener noreferrer">
          <div class="video-thumb-wrap">
            <img src="${v.thumbnail || './icons/icon.svg'}" alt="" loading="lazy" referrerpolicy="no-referrer" />
            ${v.isShort ? '<span class="video-short-tag">Shorts</span>' : ''}
            ${v.durationSec ? `<span class="video-dur">${fmtDuration(v.durationSec)}</span>` : ''}
          </div>
          <div class="video-body">
            <div class="video-title">${escapeHtml(v.title)}</div>
            ${badges.length ? `<div class="video-badges">${badges.join('')}</div>` : ''}
            <div class="video-meta">
              <span><strong>${fmtCompact(v.views)}</strong> วิว</span>
              <span>👍 ${fmtCompact(v.likes)}</span>
              <span>💬 ${fmtCompact(v.comments)}</span>
              <span>Eng ${Number(v.engRate || 0).toFixed(1)}%</span>
              <span>${fmtPublished(v.publishedAt)}</span>
            </div>
          </div>
        </a>
      `;
    }).join('');
  }

  function render() {
    if (!state.raw || !state.channelKey) return;
    const ch = state.raw.channels[state.channelKey];
    if (!ch) return;

    $('channelTitle').textContent = ch.title || ch.label || ch.id;
    $('channelHandle').textContent = ch.handle || ch.channelId || '';
    $('channelAvatar').src = ch.avatar || './icons/icon.svg';
    $('updatedAt').textContent = fmtUpdatedAt(state.raw.updatedAt);
    $('demoBadge').classList.toggle('hidden', !state.raw.isDemo);

    const enriched = enrichDaily(ch.daily || []);
    const ranged = sliceByRange(enriched, state.range);
    const latest = enriched[enriched.length - 1];

    if (latest) {
      $('kpiSubs').textContent = fmtCompact(latest.subscribers);
      $('kpiViews').textContent = fmtCompact(latest.views);
      setDeltaPill($('kpiSubsToday'), latest.hasPrev ? latest.subsDelta : 0);
      setDeltaPill($('kpiViewsToday'), latest.hasPrev ? latest.viewsDelta : 0);
      $('statVideos').textContent = fmtFull(latest.videos);
    }

    const withPrev = ranged.filter((r) => r.hasPrev);
    if (withPrev.length > 0) {
      const sumViews = withPrev.reduce((a, r) => a + r.viewsDelta, 0);
      const sumSubs = withPrev.reduce((a, r) => a + r.subsDelta, 0);
      $('statAvgViews').textContent = fmtSigned(sumViews / withPrev.length, true);
      $('statAvgSubs').textContent = fmtSigned(sumSubs / withPrev.length, true);

      const first = ranged[0];
      const last = ranged[ranged.length - 1];
      const subsPct = first.subscribers > 0 ? ((last.subscribers - first.subscribers) / first.subscribers) * 100 : 0;
      const viewsPct = first.views > 0 ? ((last.views - first.views) / first.views) * 100 : 0;
      const periodTag = state.range === 'all' ? 'ทั้งหมด' : `${state.range} วัน`;
      $('kpiSubsPct').textContent = `${subsPct >= 0 ? '+' : ''}${subsPct.toFixed(1)}% (${periodTag})`;
      $('kpiViewsPct').textContent = `${viewsPct >= 0 ? '+' : ''}${viewsPct.toFixed(1)}% (${periodTag})`;
    } else {
      $('statAvgViews').textContent = '—';
      $('statAvgSubs').textContent = '—';
      $('kpiSubsPct').textContent = '';
      $('kpiViewsPct').textContent = '';
    }

    $('tabOverview').classList.toggle('hidden', state.activeTab !== 'overview');
    $('tabVideos').classList.toggle('hidden', state.activeTab !== 'videos');

    if (state.activeTab === 'overview') {
      renderChart(ranged);
      renderDailyList(ranged);
    } else {
      renderVideosTab(ch, latest);
    }
  }

  async function loadData(bustCache = false) {
    const btn = $('refreshBtn');
    btn.classList.add('spinning');
    try {
      const q = bustCache ? `?t=${Date.now()}` : '';
      const [histRes, vidRes] = await Promise.all([
        fetch(`./data/history.json${q}`, { cache: 'no-store' }),
        fetch(`./data/videos.json${q}`, { cache: 'no-store' }).catch(() => null)
      ]);
      if (!histRes.ok) throw new Error(`HTTP ${histRes.status}`);
      state.raw = await histRes.json();
      if (vidRes && vidRes.ok) {
        state.videosRaw = await vidRes.json();
      }

      const keys = Object.keys(state.raw.channels || {});
      if (!state.channelKey || !state.raw.channels[state.channelKey]) {
        state.channelKey = keys[0] || null;
      }

      renderChannelSelector();
      render();
    } catch (err) {
      $('dailyList').innerHTML = `<div class="empty-state">โหลดข้อมูลไม่สำเร็จ (${err.message})</div>`;
    } finally {
      setTimeout(() => btn.classList.remove('spinning'), 300);
    }
  }

  function setupEvents() {
    $('refreshBtn').addEventListener('click', () => loadData(true));

    $('channelSelect').addEventListener('change', (e) => {
      state.channelKey = e.target.value;
      renderChannelSelector();
      render();
    });

    document.querySelectorAll('.main-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.main-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.activeTab = btn.dataset.tab;
        render();
      });
    });

    document.querySelectorAll('.range-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.range-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.range = btn.dataset.range;
        render();
      });
    });

    document.querySelectorAll('[data-metric]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-metric]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.metric = btn.dataset.metric;
        render();
      });
    });

    document.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-mode]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.mode = btn.dataset.mode;
        render();
      });
    });

    document.querySelectorAll('[data-vfilter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-vfilter]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.vFilter = btn.dataset.vfilter;
        render();
      });
    });

    $('videoSort').addEventListener('change', (e) => {
      state.vSort = e.target.value;
      render();
    });
  }

  function setupPWA() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    if (isStandalone) return;

    const banner = $('installBanner');
    const installBtn = $('installBtn');
    const installDesc = $('installDesc');

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredPrompt = e;
      banner.classList.remove('hidden');
    });

    installBtn.addEventListener('click', async () => {
      if (!state.deferredPrompt) return;
      state.deferredPrompt.prompt();
      await state.deferredPrompt.userChoice;
      state.deferredPrompt = null;
      banner.classList.add('hidden');
    });

    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (isIOS) {
      installDesc.textContent = 'แตะปุ่มแชร์ (ด้านล่าง) แล้วเลือก "เพิ่มไปยังหน้าจอโฮม"';
      installBtn.classList.add('hidden');
      banner.classList.remove('hidden');
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    setupEvents();
    setupPWA();
    loadData(false);
  });
})();
