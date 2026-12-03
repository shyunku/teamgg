package service

import (
	"team.gg-server/models"
	"team.gg-server/types"
)

// participantPerkVO picks the primary and secondary rune trees and the keystone
// rune from a participant's saved rune picks. The keystone is the primary-tree
// pick that sits in that tree's keystone slot (from CommunityDragon perkstyles);
// the saved picks carry no order, so it cannot be taken as "the first one".
func participantPerkVO(rows []models.MatchParticipantPerkSelectionRow, styles map[int]PerkStyleInfoVO) PerkVO {
	var vo PerkVO
	for _, row := range rows {
		switch row.Description {
		case types.PerkStyleDescriptionTypePrimary:
			vo.PrimaryPerkStyle = row.Style
			if vo.KeystonePerk == 0 && row.Perk.Valid && isKeystonePerk(styles, row.Style, int(row.Perk.Int64)) {
				vo.KeystonePerk = int(row.Perk.Int64)
			}
		case types.PerkStyleDescriptionTypeSub:
			vo.SubPerkStyle = row.Style
		}
	}
	return vo
}

func isKeystonePerk(styles map[int]PerkStyleInfoVO, styleId, perkId int) bool {
	style, ok := styles[styleId]
	if !ok {
		return false
	}
	for _, slot := range style.Slots {
		if slot.Type != types.PerkSlotTypeKeystone {
			continue
		}
		for _, id := range slot.Perks {
			if id == perkId {
				return true
			}
		}
	}
	return false
}

// LoadPerkSlotIndexes reads CommunityDragon perkstyles and maps each rune tree
// to the slot of each of its runes (0 = keystone row), for ordering saved picks.
func LoadPerkSlotIndexes() (map[int]map[int]int, error) {
	data, err := GetCDragonPerkStylesData()
	if err != nil {
		return nil, err
	}
	styles := make(map[int]PerkStyleInfoVO, len(data.Styles))
	for _, style := range data.Styles {
		styles[style.Id] = style
	}
	return perkSlotIndexes(styles), nil
}

func perkSlotIndexes(styles map[int]PerkStyleInfoVO) map[int]map[int]int {
	indexes := make(map[int]map[int]int, len(styles))
	for id, style := range styles {
		slots := make(map[int]int)
		for index, slot := range style.Slots {
			for _, perk := range slot.Perks {
				slots[perk] = index
			}
		}
		indexes[id] = slots
	}
	return indexes
}
