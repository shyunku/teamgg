package db

import "testing"

func TestConfigureRelationReads(t *testing.T) {
	t.Cleanup(func() { SetNumericRelationReads(false) })

	for _, source := range []string{"", "legacy", " Legacy "} {
		SetNumericRelationReads(true)
		if err := ConfigureRelationReads(source); err != nil {
			t.Fatalf("%q: %v", source, err)
		}
		if NumericRelationReads() || RelationQuery("legacy", "numeric") != "legacy" || RelationReadSourceName() != "legacy" {
			t.Fatalf("%q should select the legacy reads", source)
		}
	}

	for _, source := range []string{"numeric", "NUMERIC"} {
		SetNumericRelationReads(false)
		if err := ConfigureRelationReads(source); err != nil {
			t.Fatalf("%q: %v", source, err)
		}
		if !NumericRelationReads() || RelationQuery("legacy", "numeric") != "numeric" || RelationReadSourceName() != "numeric" {
			t.Fatalf("%q should select the numeric reads", source)
		}
	}

	SetNumericRelationReads(false)
	if err := ConfigureRelationReads("numric"); err == nil {
		t.Fatal("an unknown source must be rejected")
	}
	if NumericRelationReads() {
		t.Fatal("a rejected source must not change the read source")
	}
}
