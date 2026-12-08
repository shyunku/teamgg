package service

import "testing"

func TestCandidatesOnTeamsDropsCandidatesOffTheTeams(t *testing.T) {
	candidate := func(puuid string) CustomGameCandidateVO {
		return CustomGameCandidateVO{Summary: SummonerSummaryVO{Puuid: puuid}}
	}
	candidates := []CustomGameCandidateVO{candidate("a"), candidate("b"), candidate("c"), candidate("d")}
	team1 := []CustomGameParticipantVO{{Position: "TOP", Puuid: "c"}}
	team2 := []CustomGameParticipantVO{{Position: "MID", Puuid: "a"}}

	filtered := CandidatesOnTeams(candidates, team1, team2)
	if len(filtered) != 2 || filtered[0].Summary.Puuid != "a" || filtered[1].Summary.Puuid != "c" {
		t.Fatalf("expected candidates a and c in their original order, got %+v", filtered)
	}

	if empty := CandidatesOnTeams(candidates, nil, nil); empty == nil || len(empty) != 0 {
		t.Fatalf("expected an empty, non-nil list when nobody is on a team, got %#v", empty)
	}
}
