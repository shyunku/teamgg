<script>
  import { onMount } from "svelte";
  import { authStore } from "../../stores/AuthStore";
  import "./CustomGameGuide.scss";

  // owner | member | viewer
  export let role = "viewer";
  // "gameName#tagLine" of my account on the teams (member lead text)
  export let ownRiotId = null;
  export let onClose = () => {};

  const roleLabels = { owner: "방장", member: "참여자", viewer: "보기 전용" };
  const IMG = "/img/custom-game-guide";
  const masteryColors = [
    "var(--color-text-muted)",
    "var(--color-mastery-level-1)",
    "var(--color-mastery-level-2)",
    "var(--color-mastery-level-3)",
    "var(--color-mastery-level-4)",
    "var(--color-mastery-level-5)",
  ];

  // my row picture (942 x 64) shown at 0.96x; each note sits right-aligned so it ends at `end`,
  // and its leader line runs on to above or below the part and turns into it
  const scale = 0.96;
  const rowWidth = 942 * scale;
  const rowHeight = 64 * scale;
  const noteEnd = 748;
  const elbow = (x, y, top, html, end = noteEnd) => ({
    points: `${end + 6},${top} ${x * scale},${top} ${x * scale},${y * scale}`,
    right: rowWidth - end,
    top,
    html,
  });
  const notes = [
    // the line ends on the row's top border, above the gap between the '나' badge and the tier
    elbow(244, 0, -20, "<b>에메랄드색 줄</b>이 내 계정입니다.", 204),
    // preference on the upper level and the assigned-line dot on the lower one, so the two lines never cross
    elbow(842, 16, -46, "<b>라인 선호도</b>"),
    elbow(799.5, 14, -20, "<b>현재 배정된 라인 표시</b>"),
    elbow(842, 49, rowHeight + 22, "<b>라인 숙련도</b>"),
  ];

  const ownerTiles = [
    ["후보 추가", "후보 검색, 또는 멀티서치에 로비 채팅 붙여넣기"],
    ["팀 배치", "후보를 팀 칸에 끌어다 놓기 · 10명 뽑기 · 팀 바꾸기·섞기"],
    ["최적의 조합 찾기", "가중치를 정하고 '시작하기'로 자동 배치"],
    ["모든 사람의 선호도·숙련도", "누구의 줄이든 바꿀 수 있습니다"],
    ["우클릭 메뉴", "랭크 지정 · 컬러 라벨 · 제거"],
    ["리플레이 올리기", ".rofl 파일을 화면에 끌어다 놓기"],
  ];

  $: loggedIn = $authStore?.authorized === true;
  $: prefNumber = role === "member" ? 1 : 2;
  $: prefTitle =
    role === "owner"
      ? "라인 선호도·숙련도 정하는 법"
      : role === "member"
        ? "내 줄의 선호도·숙련도 정하는 법"
        : "참여자는 자기 줄에서 이렇게 정합니다";

  const onKeydown = (event) => {
    if (event.key === "Escape") onClose();
  };

  onMount(() => {
    window.addEventListener("keydown", onKeydown);
    return () => window.removeEventListener("keydown", onKeydown);
  });
</script>

<!-- svelte-ignore a11y-click-events-have-key-events -->
<div class="custom-game-guide-overlay" on:click|self={onClose}>
  <div class="custom-game-guide" role="dialog" aria-modal="true" aria-label="내전 팀 구성 사용법">
    <div class="guide-head">
      <div>
        <h2>내전 팀 구성 사용법 <span class={`role-badge ${role}`}>{roleLabels[role]}</span></h2>
        <p>
          {#if role === "owner"}
            내가 만든 내전입니다. 후보를 모아 팀을 짜면 주소로 들어온 사람도 같은 화면을 실시간으로 봅니다.
          {:else if role === "member"}
            <b>{ownRiotId ?? "내"}</b> 계정으로 이 내전에 들어와 있습니다. 내 줄의 선호도·숙련도를 정해 두면 방장이 팀을 짤 때 반영됩니다.
          {:else}
            이 내전을 보기만 할 수 있습니다. 방장이 팀을 바꾸면 바로 반영됩니다.
          {/if}
        </p>
      </div>
      <button class="guide-close" type="button" aria-label="닫기" on:click={onClose}>
        <svg width="12" height="12" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" stroke-width="1.3" /></svg>
      </button>
    </div>

    <div class="guide-body">
      {#if role === "owner"}
        <section>
          <h3><span class="n">1</span>방장이 할 수 있는 것</h3>
          <div class="tiles">
            {#each ownerTiles as [title, description]}
              <div class="tile">
                <i><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" /></svg></i>
                <div>{title}<small>{description}</small></div>
              </div>
            {/each}
          </div>
          <div class="owner-only-note">
            <i><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8z" /><circle cx="8" cy="8" r="2" /></svg></i>
            다른 사람은 자기 줄의 선호도·숙련도만 바꿀 수 있고, 후보 목록과 멀티서치는 방장에게만 보입니다.
          </div>
        </section>
      {:else if role === "viewer"}
        <section>
          <h3><span class="n">1</span>보기 전용입니다</h3>
          <div class="join">
            <div>
              <b>이 내전에 참여한다면</b>
              {#if loggedIn}
                이 내전에 들어간 Riot 계정을 연결하면 내 줄의 선호도·숙련도를 직접 정할 수 있습니다.
              {:else}
                로그인하고 이 내전에 들어간 Riot 계정을 연결하면 내 줄의 선호도·숙련도를 직접 정할 수 있습니다.
              {/if}
            </div>
            <a class="go" href={loggedIn ? "#/account" : "#/login"}>{loggedIn ? "계정 연결" : "로그인"}</a>
          </div>
        </section>
      {/if}

      <section>
        <h3><span class="n">{prefNumber}</span>{prefTitle}</h3>
        <div class="shot-wrap">
          <div class="shot">
            <img src={`${IMG}/own-row.png`} width="1884" height="128" style={`width:${rowWidth}px`} alt="내 줄" />
            <svg class="leader" width={rowWidth} height={rowHeight} aria-hidden="true">
              {#each notes as note}
                <polyline points={note.points} />
              {/each}
            </svg>
            {#each notes as note}
              <div class="note" style={`right:${note.right}px;top:${note.top}px`}><p>{@html note.html}</p></div>
            {/each}
          </div>
        </div>
        <div class="how">
          <div class="how-card">
            <h4>선호도 — 어느 라인을 하고 싶은지</h4>
            <div class="samples cycle">
              <div class="cycle-row">
                <figure><img src={`${IMG}/favor-0.png`} width="136" height="120" style="width:51px" alt="" /><span>보통</span></figure>
                <span class="cycle-arrow">좌클릭<svg width="40" height="8" viewBox="0 0 40 8" aria-hidden="true"><path d="M0 4H37" stroke="currentColor" stroke-width="1.4" /><path d="M33 1l4 3-4 3" fill="none" stroke="currentColor" stroke-width="1.4" /></svg></span>
                <figure><img src={`${IMG}/favor-1.png`} width="136" height="120" style="width:51px" alt="" /><span>괜찮음</span></figure>
                <span class="cycle-arrow">좌클릭<svg width="40" height="8" viewBox="0 0 40 8" aria-hidden="true"><path d="M0 4H37" stroke="currentColor" stroke-width="1.4" /><path d="M33 1l4 3-4 3" fill="none" stroke="currentColor" stroke-width="1.4" /></svg></span>
                <figure><img src={`${IMG}/favor-2.png`} width="136" height="120" style="width:51px" alt="" /><span>가장 원함</span></figure>
              </div>
              <div class="cycle-back">
                <svg width="312" height="24" viewBox="0 0 312 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M280 0V14H32V3" /><path d="M28.5 6.5L32 2.5l3.5 4" /></svg>
                <span>한 번 더 좌클릭하면 다시 0</span>
              </div>
              <div class="cycle-alt">
                <span class="key">우클릭</span>
                <span class="arrow"><svg width="40" height="8" viewBox="0 0 40 8" aria-hidden="true"><path d="M0 4H37" stroke="currentColor" stroke-width="1.4" /><path d="M33 1l4 3-4 3" fill="none" stroke="currentColor" stroke-width="1.4" /></svg></span>
                <span class="to"><img src={`${IMG}/favor-avoid.png`} width="136" height="120" style="width:44px" alt="" />기피</span>
                <span>한 번 더 우클릭하면 0</span>
              </div>
            </div>
            <ul class="how-list">
              <li><span>반영</span><div>선호도가 높은 라인에 배정될수록 '라인 만족도'가 올라갑니다.</div></li>
            </ul>
          </div>
          <div class="how-card">
            <h4>라인 숙련도 — 그 라인을 얼마나 잘하는지</h4>
            <div class="samples mastery">
              {#each [0, 1, 2, 3, 4, 5] as level}
                <figure>
                  <img src={`${IMG}/mastery-${level}.png`} width="120" height="36" style="width:48px" alt="" />
                  <span><b style={`color:${masteryColors[level]}`}>{level}칸</b></span>
                </figure>
              {/each}
            </div>
            <ul class="how-list">
              <li><span>클릭</span><div>n번째 칸을 누르면 n단계입니다. <mark>지금 단계 칸을 한 번 더 누르면 0칸</mark>으로 돌아갑니다.</div></li>
              <li><span>반영</span><div>배정된 라인의 숙련도가 높을수록 그 라인에서 실력을 높게 계산합니다.</div></li>
              <li><span>주의</span><div>정하지 않은 라인은 0칸(가장 낮음)으로 계산됩니다.</div></li>
            </ul>
          </div>
        </div>
        {#if role !== "viewer"}
          <div class="default-value">
            <img src={`${IMG}/row-menu.png`} width="1200" height="600" style="width:340px" alt="내 줄 우클릭 메뉴" />
            <div>
              <b>기본값으로 저장해 두면 다음 내전에서도 그대로</b><br />
              내 줄을 우클릭해 '현재 선호도·숙련도를 기본값으로 저장'을 누르면, 다른 내전에 후보로 추가될 때 이 설정으로 시작합니다.
              '기본값으로 초기화'는 저장한 값으로 되돌립니다(저장한 값이 없으면 모두 0).
            </div>
          </div>
        {/if}
      </section>
    </div>

    <div class="guide-foot">
      <span>처음 들어올 때와 역할이 바뀔 때 한 번씩 저절로 뜹니다. 제목줄 오른쪽 '사용법'으로 다시 볼 수 있습니다.</span>
      <button class="guide-ok" type="button" on:click={onClose}>확인</button>
    </div>
  </div>
</div>
