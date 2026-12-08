<script>
  import MainContentLayout from "../../layouts/MainContentLayout.svelte";
  import "./CustomGameSummary.scss";
  import DoughnutRateChart from "../../molecules/DoughnutRateChart.svelte";
  import { bgColorByRate, formatStdEn } from "../../utils/Util";
  import { socketStore } from "../../stores/SocketStore";
  import { findMostBalancedCustomGameReq } from "../../thunks/GeneralThunk";
  import { toasts } from "svelte-toasts";
  import { getCustomGameErrorMessage } from "../../utils/ApiError";
  import RangeSlider from "svelte-range-slider-pips";

  export let balance;
  export let team1TotalRatingPoint = 0;
  export let team2TotalRatingPoint = 0;
  export let fetchAllData;
  export let socketConnected;
  export let configId;
  export let dataIndex;
  export let weights;
  export let canManage = false;
  export let isOptimizing = false;
  export let onOptimizingChanged = () => {};
  // reports the run to the page (top strip, screen glow, done banner)
  export let onProgressChanged = () => {};

  let rpDifference = 0;
  let rpDifferenceRate = 0;
  let fairness = 0;
  let lineFairness = 0;
  let teamFairness = 0;
  let lineSatisfaction = 0;
  let calculatingOptimization = false;
  let localCalculating = false;
  let processType = null;
  let processRate = 0;
  let processCurrent = 0;
  let processTotal = 0;
  let initializedWeightConfigId = null;
  let lastRunFailed = false;
  // time left comes from the speed since the first progress report of this run
  let firstProgressSample = null;
  let etaText = "초기화 중…";
  let scoreWeights = {
    team: 40,
    line: 20,
    satisfaction: 40,
    mastery: 50,
  };

  const resetScoreWeights = () => {
    scoreWeights = { team: 40, line: 20, satisfaction: 40, mastery: 50 };
  };

  const updateScoreWeight = (key, value) => {
    const nextValue = Math.max(5, Math.min(90, value));
    const balanceKeys = ["team", "line", "satisfaction"];
    if (key === "mastery") {
      scoreWeights = { ...scoreWeights, mastery: Math.max(0, Math.min(100, value)) };
      return;
    }
    const otherKeys = balanceKeys.filter((otherKey) => otherKey !== key);
    const previousOtherTotal = otherKeys.reduce((total, otherKey) => total + scoreWeights[otherKey], 0);
    const nextOtherTotal = 100 - nextValue;
    const nextWeights = { ...scoreWeights, [key]: nextValue };

    otherKeys.forEach((otherKey) => {
      nextWeights[otherKey] =
        previousOtherTotal === 0
          ? nextOtherTotal / otherKeys.length
          : (scoreWeights[otherKey] * nextOtherTotal) / previousOtherTotal;
    });
    scoreWeights = nextWeights;
  };

  const describeTimeLeft = (rate) => {
    if (processType == null) return "초기화 중…";
    const now = Date.now();
    if (firstProgressSample == null) firstProgressSample = { rate, time: now };
    const elapsedSeconds = (now - firstProgressSample.time) / 1000;
    const gained = rate - firstProgressSample.rate;
    if (elapsedSeconds < 1.5 || gained < 0.02) return "남은 시간 계산 중";
    const secondsLeft = ((1 - rate) * elapsedSeconds) / gained;
    if (secondsLeft < 60) return `약 ${Math.max(1, Math.ceil(secondsLeft))}초 남음`;
    return `약 ${Math.ceil(secondsLeft / 60)}분 남음`;
  };

  const findMostBalancedCombination = async () => {
    if (!canManage || calculatingOptimization) return;
    lastRunFailed = false;
    try {
      localCalculating = true;
      onOptimizingChanged(true);
      await findMostBalancedCustomGameReq(configId, {
        tierFairnessWeight: scoreWeights.team / 100,
        lineFairnessWeight: scoreWeights.line / 100,
        lineSatisfactionWeight: scoreWeights.satisfaction / 100,
        masteryInfluenceWeight: scoreWeights.mastery / 100,
      });
      await fetchAllData();
      onOptimizingChanged(false);
    } catch (err) {
      console.error(err);
      lastRunFailed = true;
      await fetchAllData();
      toasts.add({
        title: "최적의 조합 찾기 오류",
        description: getCustomGameErrorMessage(err, "최적의 조합을 찾던 중 오류가 발생했습니다."),
        type: "error",
      });
    } finally {
      localCalculating = false;
      processType = null;
      processRate = 0;
      processCurrent = 0;
      processTotal = 0;
    }
  };

  $: if (balance) {
    fairness = balance?.fairness ?? 0;
    lineFairness = balance?.lineFairness ?? 0;
    teamFairness = balance?.tierFairness ?? 0;
    lineSatisfaction = balance?.lineSatisfaction ?? 0;
  }

  $: if (weights != null && initializedWeightConfigId !== configId) {
    scoreWeights = {
      team: (weights.tierFairness ?? 0.4) * 100,
      line: (weights.lineFairness ?? 0.2) * 100,
      satisfaction: (weights.lineSatisfaction ?? 0.4) * 100,
      mastery: (weights.masteryInfluence ?? 0.5) * 100,
    };
    initializedWeightConfigId = configId;
  }

  $: if (team1TotalRatingPoint != null && team2TotalRatingPoint != null) {
    const maximumRatingPoint = Math.max(team1TotalRatingPoint, team2TotalRatingPoint);
    rpDifference = Math.abs(team1TotalRatingPoint - team2TotalRatingPoint);
    rpDifferenceRate = maximumRatingPoint === 0 ? 0 : rpDifference / maximumRatingPoint;
  }

  $: if (socketConnected != null) {
    const onOptimizeProcess = (data) => {
      try {
        const { type, progress, total, current } = data;
        processType = type;
        processRate = progress;
        processTotal = total;
        processCurrent = current;
        localCalculating = true;
      } catch (err) {
        console.error(err);
      }
    };

    if (socketConnected) {
      socketStore.on("custom_config/optimize_process", onOptimizeProcess);
    } else {
      socketStore.off("custom_config/optimize_process", onOptimizeProcess);
    }
  }

  $: calculatingOptimization = localCalculating || isOptimizing;

  $: if (!calculatingOptimization) {
    firstProgressSample = null;
    etaText = "초기화 중…";
  } else {
    etaText = describeTimeLeft(processRate);
  }

  $: onProgressChanged({
    calculating: calculatingOptimization,
    type: processType,
    rate: processRate,
    etaText,
    failed: lastRunFailed,
  });

  $: if (dataIndex != null && !isOptimizing) {
    localCalculating = false;
  }
</script>

<div class="custom-game-summary">
  <MainContentLayout class="summary-layout">
    <div class="content">
      <div class="controller">
        <div class="process">
          <div class="process-info">
            {#if calculatingOptimization}
              <div class="label">
                {processType != null
                  ? processType === "combinating"
                    ? "조합 수집 중..."
                    : "최적의 조합 계산 중..."
                  : "초기화 중..."}
              </div>
              <div class="progress-bar">
                <DoughnutRateChart rate={processRate} cutout={34} color={"var(--color-accent)"} />
              </div>
            {:else}
              <div class="label">최적의 조합 찾기</div>
              <div class="progress-bar">
                <DoughnutRateChart rate={0} cutout={34} color={"var(--color-accent)"} />
              </div>
            {/if}
          </div>
          <!-- <div class="current-process">
            {#if calculatingOptimization && processType != null}
              {`${formatStdEn(processCurrent)}/${formatStdEn(processTotal)}`}
            {:else}
              조합 대기 중
            {/if}
          </div> -->
          {#if calculatingOptimization}
            <div class="find-optimized running">{etaText}</div>
          {:else if !canManage}
            <div class="find-optimized locked"><svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="7" width="10" height="7.5" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg>방장만 실행</div>
          {:else}
            <button class="find-optimized" on:click={findMostBalancedCombination}>시작하기</button>
          {/if}
        </div>
        <div class="options">
          <div class="options-header">
            <span>밸런스 가중치</span>
            <button on:click={resetScoreWeights} disabled={!canManage || calculatingOptimization}>기본값</button>
            {#if !canManage}
              <span class="lock-note"><svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="7" width="10" height="7.5" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg>방장만 조절</span>
            {/if}
          </div>
          <div class="option">
            <div class="label">팀 밸런스</div>
            <div class="slider">
              <RangeSlider
                min={5}
                max={90}
                range={"min"}
                values={[scoreWeights.team]}
                step={1}
                disabled={!canManage || calculatingOptimization}
                on:change={(event) => updateScoreWeight("team", event.detail.value)}
              />
            </div>
            <div class="value">{scoreWeights.team.toFixed(0)}%</div>
          </div>
          <div class="option">
            <div class="label">라인 밸런스</div>
            <div class="slider">
              <RangeSlider
                min={5}
                max={90}
                range={"min"}
                values={[scoreWeights.line]}
                step={1}
                disabled={!canManage || calculatingOptimization}
                on:change={(event) => updateScoreWeight("line", event.detail.value)}
              />
            </div>
            <div class="value">{scoreWeights.line.toFixed(0)}%</div>
          </div>
          <div class="option">
            <div class="label">라인 선호도</div>
            <div class="slider">
              <RangeSlider
                min={5}
                max={90}
                range={"min"}
                values={[scoreWeights.satisfaction]}
                step={1}
                disabled={!canManage || calculatingOptimization}
                on:change={(event) => updateScoreWeight("satisfaction", event.detail.value)}
              />
            </div>
            <div class="value">{scoreWeights.satisfaction.toFixed(0)}%</div>
          </div>
          <div class="option mastery-option">
            <div class="label">숙련도 반영률</div>
            <div class="slider">
              <RangeSlider
                min={0}
                max={100}
                range={"min"}
                values={[scoreWeights.mastery]}
                step={1}
                disabled={!canManage || calculatingOptimization}
                on:change={(event) => updateScoreWeight("mastery", event.detail.value)}
              />
            </div>
            <div class="value">{scoreWeights.mastery.toFixed(0)}%</div>
          </div>
        </div>
      </div>

      <div class="stats">
        <div class="stat highlight" style={`background-color: ${bgColorByRate(fairness)};`}>
          <div class="label">총 밸런스</div>
          <div class="chart"><DoughnutRateChart cutout={42} rate={fairness} color={"var(--color-accent)"} /></div>
        </div>
        <div class="stat">
          <div class="label">팀 전력 균형</div>
          <div class="chart"><DoughnutRateChart cutout={42} rate={teamFairness} color={"var(--color-success)"} /></div>
        </div>
        <div class="stat">
          <div class="label">라인별 전력 균형</div>
          <div class="chart"><DoughnutRateChart cutout={42} rate={lineFairness} color={"var(--color-warning)"} /></div>
        </div>
        <div class="stat">
          <div class="label">라인 만족도</div>
          <div class="chart">
            <DoughnutRateChart cutout={42} rate={lineSatisfaction} color={"var(--color-danger)"} />
          </div>
        </div>
        <div class="stat">
          <div class="label">LP 차이</div>
          <div class="chart">
            <DoughnutRateChart
              rate={rpDifferenceRate}
              text={formatStdEn(rpDifference)}
              reversed={true}
              color={"var(--color-info)"}
            />
          </div>
        </div>
      </div>
    </div>
    <div class="interaction-help">
      선호도는 좌클릭으로 0→1→2, 우클릭으로 기피(-1)를 설정합니다. 숙련도는 막대를 눌러 0~5단계로 설정하며, 현재 배정
      라인의 숙련도가 티어 RP를 보정합니다. 노란 점은 현재 적용 중인 라인입니다.
    </div>
  </MainContentLayout>
</div>
