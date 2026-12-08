<script>
  import { toasts } from "svelte-toasts";
  import SafeImg from "../../../atoms/SafeImg.svelte";
  import LinePosition from "../../../molecules/LinePosition.svelte";
  import LineMasteryLevel from "../../../molecules/LineMasteryLevel.svelte";
  import TierRank from "../../../molecules/TierRank.svelte";
  import {
    championIconUrl,
    getTierRankByRatingPointReq,
    profileIconUrl,
    setCustomGameParticipantColorCodeReq,
  } from "../../../thunks/GeneralThunk";
  import {
    CustomGameTeammateColorLabelKeys,
    CustomGameTeammateColorLabels,
    TeamPositionKeyType,
    TeamPositionType,
  } from "../../../types/General";
  import { formatMasteryPoints, formatRankKr, formatTierKr } from "../../../utils/Util";
  import "./CustomGameContentTeam.scss";
  import ContextDiv from "../../../components/ContextDiv.svelte";
  import ContextMenu from "../../../components/ContextMenu.svelte";
  import TierRankGroup from "../../../molecules/TierRankGroup.svelte";
  import JsxUtil from "../../../utils/JsxUtil";
  import ContextMenuItem from "../../../components/ContextMenuItem.svelte";
  import ContextMenuInner from "../../../components/ContextMenuInner.svelte";
  import { getCustomGameErrorMessage } from "../../../utils/ApiError";

  export let configId;
  export let positions;
  export let team;
  export let teamIndex = 0;

  export let onParticipantDragStart;
  export let onParticipantDragEnd;
  export let onCandidateDrop;
  export let onCandidateDragEnter;
  export let onCandidateDragOver;
  export let onCandidateDragLeave;
  export let onCandidateDelete;

  export let onCandidateChangeFavorPosition;
  export let onCandidateChangeLineMastery;
  export let setCustomCandidateCustomTierRank;

  export let draggingCandidate;
  export let draggingParticipant;
  export let candidateHoverTarget;
  export let canManage = false;
  export let ownedPuuids = [];
  export let isOptimizing = false;
  export let viewingPuuids = [];
  export let saveDefaultFavorPosition = () => {};
  export let resetFavorPositionToDefault = () => {};
  // the coach bubble opens on this player's row (my row), and my row flashes when the optimization finishes
  export let coachPuuid = null;
  export let flashOwn = false;
  export let onCoachDismiss = () => {};

  export let totalRatingPoint = 0;
  let teammateCount = 0;
  let avgTierRank = null;

  const isOwnedRiotAccount = (puuid) => puuid != null && ownedPuuids.includes(puuid);
  const canEditPreference = (puuid) => !isOptimizing && (canManage || isOwnedRiotAccount(puuid));

  const isMobile = /Mobi|Android/i.test(navigator.userAgent);

  const positionNames = { TOP: "탑", JUNGLE: "정글", MID: "미드", ADC: "원딜", SUPPORT: "서폿" };
  const apexTiers = ["MASTER", "GRANDMASTER", "CHALLENGER"];
  const tierLabel = (tierRank) =>
    apexTiers.includes(tierRank?.tier) ? formatTierKr(tierRank?.tier) : `${formatTierKr(tierRank?.tier)} ${formatRankKr(tierRank?.rank)}`;
  const tierEmblemUrl = (tier) => {
    const name = tier?.toLowerCase() ?? "";
    return `/img/tier/Rank=${name.charAt(0).toUpperCase()}${name.slice(1)}.png`;
  };

  const setParticipantColorLabel = async (puuid, color) => {
    if (!canManage || isOptimizing) return;
    console.log(puuid, color);
    try {
      await setCustomGameParticipantColorCodeReq(configId, puuid, color);
    } catch (err) {
      console.log(err);
      const code = err?.response?.status;
      switch (code) {
        case 406:
          toasts.add({
            title: "컬러 지정 실패",
            description: "해당 컬러 지정 시 팀을 분리할 수 없는 경우가 발생합니다.",
            duration: 3000,
            type: "error",
          });
          break;
        case 409:
          toasts.add({
            title: "컬러 지정 실패",
            description: "6명 이상의 소환사에게 동일한 컬러를 지정할 수 없습니다.",
            duration: 3000,
            type: "error",
          });
          break;
        default:
          toasts.add({
            title: "컬러 지정 실패",
            description: getCustomGameErrorMessage(err, "컬러 지정에 실패했습니다."),
            duration: 3000,
            type: "error",
          });
          break;
      }
    }
  };

  let averageTierRequest = 0;
  const fetchAverageTierRank = async (avgRatingPoint) => {
    const request = ++averageTierRequest;
    try {
      const resp = await getTierRankByRatingPointReq(avgRatingPoint);
      // an earlier request that answers late must not replace the current tier
      if (request !== averageTierRequest) return;
      avgTierRank = {
        tier: resp.tier,
        rank: resp.rank,
        lp: resp.lp,
      };
    } catch (err) {
      console.log(err);
      toasts.add({
        title: "평균 티어 조회 실패",
        description: "평균 티어 조회에 실패했습니다.",
        duration: 3000,
        type: "error",
      });
    }
  };

  const goToPlayerPage = (e, gameName, tagLine) => {
    e.stopPropagation();
    window.open(`#/player/${gameName}/${tagLine ?? "KR1"}`, "_blank");
  };

  $: teammateCount = Object.values(team ?? {}).filter((p) => p != null).length;
  $: coachInTeam = coachPuuid != null && Object.values(team ?? {}).some((p) => p?.summary?.puuid === coachPuuid);

  $: if (totalRatingPoint != null && teammateCount != null) {
    if (teammateCount === 0) {
      averageTierRequest++;
      avgTierRank = null;
    } else {
      let avgRatingPoint = totalRatingPoint / teammateCount;
      fetchAverageTierRank(avgRatingPoint);
    }
  }
</script>

<div class={`team team${teamIndex} card`} class:coach-open={coachInTeam}>
  <div class="header">
    <div class="title">팀 {teamIndex}</div>
    <div class="rating">
      <div class="label">총 레이팅</div>
      <div class="value">{Number.isFinite(totalRatingPoint) ? totalRatingPoint : 0} RP</div>
    </div>
    <div class="avg-tier">
      <div class="label">평균 티어</div>
      <div class="value">
        {#if avgTierRank != null}
          <TierRank tier={avgTierRank?.tier} rank={avgTierRank?.rank} lp={avgTierRank?.lp} />
        {:else}
          -
        {/if}
      </div>
    </div>
  </div>
  <div class="body">
    <div class="placeholder">팀에 배정된 후보가 없습니다.</div>
    <div class="summoners">
      {#each positions as pos}
        {@const p = team[pos]}
        {@const puuid = p?.summary?.puuid ?? null}
        {@const gameName = p?.summary?.gameName ?? null}
        {@const dropKey = `team${teamIndex}-${pos}`}
        {@const posFavor = p?.positionFavor}
        {@const posMastery = p?.positionMastery}
        {@const participantRanks = [
          { key: "지정", tierRank: p?.customRank },
          { key: "솔랭", tierRank: p?.soloRank },
          { key: "자랭", tierRank: p?.flexRank },
        ]}
        {@const masteries = (p?.mastery ?? []).sort((a, b) => b?.championPoints - a?.championPoints).slice(0, 7)}
        {@const pRank = participantRanks.reduce((acc, cur) => {
          if (cur?.tierRank == null) return acc;
          if (acc != null) return acc;
          return cur;
        }, null)}
        {@const ownRow = isOwnedRiotAccount(puuid)}
        {@const coachHere = puuid != null && puuid === coachPuuid}
        <ContextDiv
          class={"summoner" +
            JsxUtil.class(CustomGameTeammateColorLabelKeys[p?.colorCode]?.toLowerCase() ?? "") +
            JsxUtil.class(p != null && pRank != null ? `tier-${pRank.tierRank?.tier?.toLowerCase()}` : "") +
            JsxUtil.classByCondition(ownRow, "own-account") +
            JsxUtil.classByCondition(ownRow && flashOwn, "flash")}
          draggable={canManage && !isOptimizing}
          onDragStart={(e) => onParticipantDragStart(e, puuid, pos, teamIndex)}
          onDragEnd={onParticipantDragEnd}
        >
          {#if p != null}
            <ContextMenu className="summoner-menus">
              <ContextMenuItem class={"menu" + JsxUtil.classByCondition(!canManage || isOptimizing, "disabled")}>
                <div class="label">
                  {gameName} 랭크 지정
                </div>
                {#if canManage && !isOptimizing}
                  <ContextMenuInner class="tier-rank-group">
                    <TierRankGroup
                      onSelect={(tier, rank) => {
                        setCustomCandidateCustomTierRank(puuid, tier, rank);
                      }}
                    />
                  </ContextMenuInner>
                {/if}
              </ContextMenuItem>
              <ContextMenuItem class={"menu" + JsxUtil.classByCondition(!canManage || isOptimizing, "disabled")}>
                <div class="label">
                  {gameName} 컬러 지정
                </div>
                {#if canManage && !isOptimizing}
                  <ContextMenuInner class="color-label-group">
                    <div class="color-label" on:click={(e) => setParticipantColorLabel(puuid, 0)}>
                      <div class="color-ball"></div>
                      <div class="label">컬러 제거</div>
                    </div>
                    {#each Object.keys(CustomGameTeammateColorLabels) as color}
                      <div
                        class="color-label"
                        on:click={(e) => setParticipantColorLabel(puuid, CustomGameTeammateColorLabels[color])}
                      >
                        <div class="color-ball {color.toLowerCase()}"></div>
                        <div class="label">{color}</div>
                      </div>
                    {/each}
                  </ContextMenuInner>
                {/if}
              </ContextMenuItem>
              {#if isOwnedRiotAccount(puuid)}
                <ContextMenuItem
                  class={"menu" + JsxUtil.classByCondition(isOptimizing, "disabled")}
                  on:click={() => saveDefaultFavorPosition(puuid)}
                >
                  현재 선호도·숙련도를 기본값으로 저장
                </ContextMenuItem>
                <ContextMenuItem
                  class={"menu" + JsxUtil.classByCondition(isOptimizing, "disabled")}
                  on:click={() => resetFavorPositionToDefault(puuid)}
                >
                  선호도·숙련도를 기본값으로 초기화
                </ContextMenuItem>
              {/if}
              <ContextMenuItem
                class={"menu" + JsxUtil.classByCondition(!canManage || isOptimizing, "disabled")}
                on:click={() => onCandidateDelete(puuid)}>{gameName} 제거</ContextMenuItem
              >
            </ContextMenu>
          {/if}
          {#if draggingCandidate || draggingParticipant}
            <div
              class="droppable-zone"
              on:drop={(e) => onCandidateDrop(e, teamIndex, pos)}
              on:dragenter={(e) => onCandidateDragEnter(e, dropKey)}
              on:dragover={onCandidateDragOver}
              on:dragleave={(e) => onCandidateDragLeave(e, dropKey)}
            >
              {#if candidateHoverTarget === dropKey}
                <div class="hover-placeholder">{TeamPositionType[pos]}에 후보 배정</div>
              {/if}
            </div>
          {/if}
          {#if coachHere}
            <i class="own-ring"></i>
          {/if}
          <div class="position">
            <LinePosition
              position={pos?.toLowerCase()}
              interactive={false}
              strength={1}
              size={20}
              highlightColor={ownRow ? "var(--color-own-account)" : null}
            />
            <span class="position-name">{positionNames[pos]}</span>
          </div>
          {#if p != null}
            <div class="profile-icon img" class:viewing={viewingPuuids.includes(puuid)}>
              <SafeImg src={profileIconUrl(p?.summary?.profileIconId)} />
              {#if viewingPuuids.includes(puuid)}
                <span class="viewing-indicator" title="현재 이 구성을 보고 있습니다."></span>
              {/if}
            </div>
            <!-- svelte-ignore a11y-click-events-have-key-events -->
            <div class="name-most-champions">
              <div class="name">
                <div class="name-bundle" on:click={(e) => goToPlayerPage(e, p?.summary?.gameName, p?.summary?.tagLine)}>
                  {#if p?.summary?.gameName != null && p?.summary?.tagLine != null}
                    <div class="game-name">{gameName}</div>
                    <div class="tag">#{p?.summary?.tagLine}</div>
                  {:else}
                    <div class="game-name">-</div>
                  {/if}
                </div>
                {#if ownRow}
                  <span class="me-badge" title="내 Riot 계정">나</span>
                {/if}
              </div>
              <div class="tier-block" class:unranked={pRank == null}>
                {#if pRank != null}
                  <i class="emblem" style={`background-image:url('${tierEmblemUrl(pRank.tierRank?.tier)}')`}></i>
                  <span class="tier-text"><b>{tierLabel(pRank.tierRank)}</b><small>{pRank.key}</small></span>
                {:else}
                  <i class="emblem"></i>
                  <span class="tier-text"><b>언랭</b></span>
                {/if}
              </div>
              <div class="most-champions">
                {#each masteries as m}
                  <div class="most-champion">
                    <div class="champion-icon img">
                      <SafeImg src={championIconUrl(m?.championId)} />
                    </div>
                    <div class="score">{formatMasteryPoints(m?.championPoints)}</div>
                  </div>
                {/each}
              </div>
            </div>
            <div class="available-lines">
              {#each Object.keys(TeamPositionKeyType) as key}
                {@const lowerKey = key?.toLowerCase() ?? "-"}
                {@const strength = posFavor?.[lowerKey] ?? 0}
                <div class="line">
                  <div class="line-position-control">
                    <LinePosition
                      position={lowerKey}
                      interactive={true}
                      disabled={!canEditPreference(puuid)}
                      strength={strength ?? 0}
                      showStrength={true}
                      size={20}
                      onClick={(en) => {
                        onCandidateChangeFavorPosition(p?.summary?.puuid, key, en);
                      }}
                    />
                    {#if pos === key}
                      <span class="current-position" title="현재 적용된 라인"></span>
                    {/if}
                  </div>
                  <LineMasteryLevel
                    level={posMastery?.[lowerKey] ?? 0}
                    disabled={!canEditPreference(puuid)}
                    onChange={(level) => onCandidateChangeLineMastery(puuid, lowerKey, level)}
                  />
                </div>
              {/each}
              {#if coachHere}
                <div class="coach" role="dialog" aria-label="내 줄 안내">
                  라인 아이콘을 누르면 <b>선호도</b>가 0→1→2로 바뀌고, 우클릭하면 기피가 됩니다. 아래 막대는 <b>숙련도</b>입니다.
                  지금 단계 칸을 한 번 더 누르면 0칸이 됩니다.
                  <div class="ok"><button type="button" on:click|stopPropagation={onCoachDismiss}>확인</button></div>
                </div>
              {/if}
            </div>
          {:else}
            <div class="empty-placeholder">배정된 소환사가 없습니다.</div>
          {/if}
        </ContextDiv>
      {/each}
    </div>
  </div>
</div>
