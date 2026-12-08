package service

// CandidatesOnTeams keeps only the candidates placed on either team.
// Non-managers get this list: the candidate pool off the teams is shown to the creator only.
func CandidatesOnTeams(candidates []CustomGameCandidateVO, team1, team2 []CustomGameParticipantVO) []CustomGameCandidateVO {
	onTeams := make(map[string]struct{}, len(team1)+len(team2))
	for _, participant := range team1 {
		onTeams[participant.Puuid] = struct{}{}
	}
	for _, participant := range team2 {
		onTeams[participant.Puuid] = struct{}{}
	}
	filtered := make([]CustomGameCandidateVO, 0, len(onTeams))
	for _, candidate := range candidates {
		if _, ok := onTeams[candidate.Summary.Puuid]; ok {
			filtered = append(filtered, candidate)
		}
	}
	return filtered
}
