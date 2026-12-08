<script>
  import { toasts } from "svelte-toasts";
  import CustomGameContent from "../organisms/custom-game-config/CustomGameContent.svelte";
  import CustomGameHeader from "../organisms/custom-game-config/CustomGameHeader.svelte";
  import CustomGameSummary from "../organisms/custom-game-config/CustomGameSummary.svelte";
  import CustomGameGuide from "../organisms/custom-game-config/CustomGameGuide.svelte";
  import { customGameGuideStore } from "../stores/CustomGameGuideStore";
  import { get } from "svelte/store";
  import { getCustomGameBalanceReq, getCustomGameConfigurationInfo } from "../thunks/GeneralThunk";
  import { onDestroy, onMount } from "svelte";
  import { socketStore } from "../stores/SocketStore";
  import { loadReplayAnalyses, openReplayAnalysisModal } from "../stores/ReplayAnalysisStore";
  import MainContentLayout from "../layouts/MainContentLayout.svelte";
  import PageSkeleton from "../molecules/PageSkeleton.svelte";

  export let params = {};
  let data = null;
  let dataIndex = 0;
  let team1TotalRatingPoint = 0;
  let team2TotalRatingPoint = 0;

  let candidates = [];
  let weights = null;

  let team1ParticipantsMap = {};
  let team2ParticipantsMap = {};

  let socketConnected = false;
  let canManage = false;
  let ownedPuuids = [];
  let isOptimizing = false;
  let viewingPuuids = [];
  let unsubscribeSocket = () => {};
  let replayDragDepth = 0;
  let replayFileDragging = false;
  let loading = true;

  // guide popup, coach bubble on my row, and the optimization run shown to everyone in the room
  let guideOpen = false;
  let run = { calculating: false, type: null, rate: 0, etaText: "", failed: false };
  let doneShown = false;
  let doneLeaving = false;
  let flashOwn = false;
  let doneTimers = [];

  $: teamPuuids = [...Object.values(team1ParticipantsMap), ...Object.values(team2ParticipantsMap)].filter(
    (puuid) => puuid != null,
  );
  $: ownTeamPuuid = teamPuuids.find((puuid) => ownedPuuids.includes(puuid)) ?? null;
  // owner: the creator; member: my Riot account is on a team; viewer: anyone else
  $: role = data == null ? null : canManage ? "owner" : ownTeamPuuid != null ? "member" : "viewer";
  $: ownSummary = candidates.find((candidate) => candidate?.summary?.puuid === ownTeamPuuid)?.summary ?? null;
  $: ownRiotId = ownSummary?.gameName != null ? `${ownSummary.gameName}#${ownSummary.tagLine ?? ""}` : null;

  // the guide opens by itself once per role (first visit, and again when my role changes), never during a run
  const openGuideOnce = (currentRole) => {
    if (get(customGameGuideStore)?.guideSeen?.[currentRole]) return;
    customGameGuideStore.update((value) => ({
      ...value,
      guideSeen: { ...(value?.guideSeen ?? {}), [currentRole]: true },
    }));
    guideOpen = true;
  };
  $: if (role != null && !loading && !run.calculating) openGuideOnce(role);

  // the coach bubble shows on my row after the guide closes, until "확인" (once per role)
  $: coachPuuid =
    (role === "owner" || role === "member") &&
    ownTeamPuuid != null &&
    !guideOpen &&
    !run.calculating &&
    !$customGameGuideStore?.coachSeen?.[role]
      ? ownTeamPuuid
      : null;
  const dismissCoach = () => {
    const currentRole = role;
    customGameGuideStore.update((value) => ({
      ...value,
      coachSeen: { ...(value?.coachSeen ?? {}), [currentRole]: true },
    }));
  };

  const clearDoneTimers = () => {
    doneTimers.forEach((timer) => clearTimeout(timer));
    doneTimers = [];
  };
  // "found" banner: fades in, stays about 5 s, then fades out; my row flashes meanwhile
  const showDone = () => {
    clearDoneTimers();
    doneShown = true;
    doneLeaving = false;
    flashOwn = true;
    doneTimers = [
      setTimeout(() => (flashOwn = false), 3600),
      setTimeout(() => (doneLeaving = true), 5000),
      setTimeout(() => {
        doneShown = false;
        doneLeaving = false;
      }, 5900),
    ];
  };
  const onProgressChanged = (next) => {
    const finished = run.calculating && !next.calculating;
    run = next;
    if (finished && !next.failed) showDone();
  };
  $: runPercent = Math.round(Math.max(0, Math.min(1, run.rate ?? 0)) * 100);
  $: runProgressText = run.type == null ? run.etaText : `${runPercent}% · ${run.etaText}`;

  const containsFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes("Files");
  const onReplayDragEnter = (event) => {
    if (!containsFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    replayDragDepth += 1;
    replayFileDragging = true;
  };
  const onReplayDragOver = (event) => {
    if (!containsFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = canManage ? "copy" : "none";
  };
  const onReplayDragLeave = (event) => {
    if (!replayFileDragging) return;
    event.stopPropagation();
    replayDragDepth = Math.max(0, replayDragDepth - 1);
    if (replayDragDepth === 0) replayFileDragging = false;
  };
  const onReplayDrop = (event) => {
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    replayDragDepth = 0;
    replayFileDragging = false;
    if (!canManage) {
      toasts.add({ title: "권한 없음", description: "내전 리플레이 업로드는 방장만 할 수 있습니다.", type: "warning" });
      return;
    }
    const replay = files.find((file) => file.name.toLowerCase().endsWith(".rofl"));
    if (!replay) {
      toasts.add({ title: "파일 형식 오류", description: ".rofl 리플레이 파일을 선택해주세요.", type: "warning" });
      return;
    }
    void openReplayAnalysisModal({ file: replay, customGameId: params.id, canManage }).catch((err) => {
      toasts.add({
        title: "리플레이 분석 실패",
        description: err?.response?.data?.error?.message ?? err?.message ?? "리플레이 분석을 시작하지 못했습니다.",
        type: "error",
      });
    });
  };

  const onViewersChanged = (payload) => {
    viewingPuuids = payload?.puuids ?? [];
  };

  const onReplayAnalysisUpdated = () => {
    void loadReplayAnalyses(params.id, false).catch(() => undefined);
  };

  const updateBalance = async () => {
    try {
      const resp = await getCustomGameBalanceReq(params.id);
      data.balance = resp;
      console.log(resp);
    } catch (err) {
      console.error(err);
      toasts.add({
        title: "밸런스 업데이트 실패",
        description: "밸런스 업데이트에 실패했습니다.",
        duration: 3000,
        type: "error",
      });
    }
  };

  const fetchAllData = async () => {
    const initialLoad = data == null;
    if (initialLoad) loading = true;
    try {
      const resp = await getCustomGameConfigurationInfo(params.id);
      data = resp;
      dataIndex++;

      console.log(data);

      candidates = data.candidates;
      team1ParticipantsMap = data.team1.reduce((acc, cur) => {
        acc[cur?.position] = cur?.puuid;
        return acc;
      }, {});
      team2ParticipantsMap = data.team2.reduce((acc, cur) => {
        acc[cur?.position] = cur?.puuid;
        return acc;
      }, {});
      weights = data.weights;
      canManage = data.canManage === true;
      ownedPuuids = data.ownedPuuids ?? [];
      isOptimizing = data.isOptimizing === true;
      console.log(resp);
    } catch (err) {
      console.error(err);
    } finally {
      if (initialLoad) loading = false;
    }
  };

  onMount(() => {
    fetchAllData();
    socketStore.initialize();
    socketStore.on("custom_config/viewers", onViewersChanged);
    socketStore.on("custom_config/replay_analysis_updated", onReplayAnalysisUpdated);
    unsubscribeSocket = socketStore.subscribe((value) => {
      socketConnected = value?.connected;
      if (value?.connected) {
        socketStore.emit("join_custom_config_room", params.id);
      }
    });
    socketStore.on("custom_config/updated", () => {
      fetchAllData();
    });
  });

  onDestroy(() => {
    clearDoneTimers();
    socketStore.off("custom_config/viewers", onViewersChanged);
    socketStore.off("custom_config/replay_analysis_updated", onReplayAnalysisUpdated);
    unsubscribeSocket();
    socketStore.disconnect();
  });
</script>

<svelte:window
  on:dragenter|capture={onReplayDragEnter}
  on:dragover|capture={onReplayDragOver}
  on:dragleave|capture={onReplayDragLeave}
  on:drop|capture={onReplayDrop}
/>

{#if run.calculating}
  <div class="optimize-glow" aria-hidden="true"></div>
{/if}
{#if doneShown}
  <div class="optimize-done" class:leave={doneLeaving} role="status">
    <span class="check">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" /></svg>
    </span>
    최적의 조합을 찾았습니다
  </div>
{/if}
{#if replayFileDragging}
  <div class="replay-page-drop-overlay">
    <div>
      <strong>내전 리플레이 분석</strong>
      <span>{canManage ? "ROFL 파일을 놓아 업로드하세요." : "리플레이 업로드는 방장만 할 수 있습니다."}</span>
    </div>
  </div>
{/if}
<svelte:head>
  <title>내전 팀 구성</title>
</svelte:head>

{#if loading}
  <MainContentLayout>
    <PageSkeleton sections={3} rows={4} />
  </MainContentLayout>
{:else}
<CustomGameHeader
  configId={data?.id}
  name={data?.name}
  lastUpdatedAt={data?.lastUpdatedAt}
  canEdit={canManage}
  locked={isOptimizing}
  {role}
  onOpenGuide={() => (guideOpen = true)}
  onNameChanged={(name, lastUpdatedAt) => {
    data = { ...data, name, lastUpdatedAt };
  }}
/>
{#if run.calculating}
  <div class="optimize-strip">
    <MainContentLayout>
      <div class="strip-inner">
        <span class="spinner"></span>
        <b>최적의 조합을 찾는 중</b>
        <div class="strip-bar"><i style={`width:${runPercent}%`}></i></div>
        <span class="strip-progress">{runProgressText}</span>
        <span class="strip-sub">
          {canManage
            ? "끝나면 팀이 자동으로 바뀝니다."
            : "끝나면 팀이 자동으로 바뀝니다. 그동안은 선호도·숙련도를 바꿀 수 없습니다."}
        </span>
      </div>
    </MainContentLayout>
  </div>
{/if}
<CustomGameSummary
  balance={data?.balance}
  configId={data?.id}
  {dataIndex}
  {weights}
  {canManage}
  {isOptimizing}
  onOptimizingChanged={(value) => {
    isOptimizing = value;
    if (data) data = { ...data, isOptimizing: value };
  }}
  {socketConnected}
  {fetchAllData}
  {team1TotalRatingPoint}
  {team2TotalRatingPoint}
  {onProgressChanged}
/>
<CustomGameContent
  bind:team1TotalRatingPoint
  bind:team2TotalRatingPoint
  configId={data?.id}
  {candidates}
  {team1ParticipantsMap}
  {team2ParticipantsMap}
  {updateBalance}
  {fetchAllData}
  {canManage}
  {ownedPuuids}
  {isOptimizing}
  {viewingPuuids}
  {coachPuuid}
  {flashOwn}
  onCoachDismiss={dismissCoach}
/>
{#if guideOpen && role != null}
  <CustomGameGuide {role} {ownRiotId} onClose={() => (guideOpen = false)} />
{/if}
{/if}
<style lang="scss">
  @import "../styles/variables.scss";

  .replay-page-drop-overlay {
    position: fixed;
    z-index: 1100;
    inset: 58px 0 0;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    background: rgba(2, 6, 20, 0.76);
    backdrop-filter: blur(5px);

    > div {
      display: flex;
      width: min(520px, calc(100vw - 40px));
      height: 180px;
      align-items: center;
      justify-content: center;
      flex-direction: column;
      border: 2px dashed $color-highlight;
      border-radius: 12px;
      background: rgba(79, 140, 255, 0.08);
      box-shadow: 0 0 32px $color-highlight-glow;
    }

    strong { color: $color-text-primary; font-size: 20px; }
    span { margin-top: 9px; color: $color-highlight-light; font-size: 13px; }
  }

  // the whole screen glows softly while the optimization runs
  .optimize-glow {
    position: fixed;
    inset: 0;
    z-index: 990;
    pointer-events: none;
    animation: optimize-glow 1.8s ease-in-out infinite;
  }

  @keyframes optimize-glow {
    0%,
    100% {
      box-shadow:
        inset 0 0 0 2px rgba(139, 92, 246, 0.55),
        inset 0 0 40px rgba(139, 92, 246, 0.25);
    }
    50% {
      box-shadow:
        inset 0 0 0 3px rgba(196, 181, 253, 0.9),
        inset 0 0 70px rgba(139, 92, 246, 0.45);
    }
  }

  // progress strip under the title band; stays at the top while the page scrolls
  .optimize-strip {
    position: sticky;
    top: 0;
    z-index: 7;
    width: 100%;
    border-bottom: 1px solid rgba(139, 92, 246, 0.5);
    background-color: rgba(23, 17, 52, 0.97);

    .strip-inner {
      display: flex;
      align-items: center;
      gap: 14px;
      width: 100%;
      height: 46px;
      color: $color-text-primary;
      font-size: 13px;

      b {
        font-weight: 700;
      }
    }

    .spinner {
      flex: none;
      width: 14px;
      height: 14px;
      box-sizing: border-box;
      border: 2px solid rgba(196, 181, 253, 0.25);
      border-top-color: $color-accent-light;
      border-radius: 50%;
      animation: optimize-spin 0.9s linear infinite;
    }

    .strip-bar {
      flex: 1;
      max-width: 420px;
      height: 6px;
      overflow: hidden;
      border-radius: 3px;
      background-color: #1d2846;

      i {
        display: block;
        height: 100%;
        background: linear-gradient(90deg, #6d3df0, $color-accent-light);
        // progress arrives in steps; the bar eases to each new value
        transition: width 0.6s ease;
      }
    }

    .strip-progress {
      color: $color-accent-light;
      white-space: nowrap;
    }

    .strip-sub {
      margin-left: auto;
      color: $color-text-muted;
      font-size: 12px;
      line-height: 1.5;
      white-space: nowrap;
    }
  }

  // narrow screens: the note goes to its own line under the bar
  @media screen and (max-width: 768px) {
    .optimize-strip {
      .strip-inner {
        flex-wrap: wrap;
        row-gap: 4px;
        height: auto;
        padding: 9px 0;
      }

      .strip-bar {
        flex: 1 1 60px;
      }

      .strip-sub {
        flex-basis: 100%;
        margin-left: 0;
        white-space: normal;
      }
    }
  }

  @keyframes optimize-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .optimize-done {
    display: flex;
    position: fixed;
    left: 50%;
    top: 80px;
    z-index: 995;
    align-items: center;
    gap: 10px;
    padding: 10px 18px 10px 12px;
    transform: translateX(-50%);
    border: 1px solid rgba(67, 209, 122, 0.6);
    border-radius: 12px;
    background-color: #10301f;
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
    color: #8ce8b0;
    font-size: 14px;
    font-weight: 700;
    white-space: nowrap;
    animation: optimize-done-in 0.45s ease-out;
    transition:
      opacity 0.9s ease,
      transform 0.9s ease;

    &.leave {
      opacity: 0;
      transform: translate(-50%, -10px);
    }

    .check {
      display: grid;
      place-items: center;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background-color: $color-success;
      color: #04140b;
    }
  }

  @keyframes optimize-done-in {
    from {
      opacity: 0;
      transform: translate(-50%, -10px);
    }
  }
</style>
