package statistics

import (
	"context"
	"os"
	"testing"
	"time"

	_ "github.com/go-sql-driver/mysql"
	"github.com/jmoiron/sqlx"
)

// TestStatisticsDBDropsConnectionsClosedByServer reproduces #92 on a disposable
// MySQL (TEAMGG_NUMERIC_KEY_MYSQL_TEST_DSN): the server closes a pooled
// connection after its wait_timeout, and the next dedicated collection
// connection must still work. Production waits 8 hours; the test sets a
// 3-second session wait_timeout.
func TestStatisticsDBDropsConnectionsClosedByServer(t *testing.T) {
	dsn := os.Getenv("TEAMGG_NUMERIC_KEY_MYSQL_TEST_DSN")
	if dsn == "" {
		t.Skip("TEAMGG_NUMERIC_KEY_MYSQL_TEST_DSN is not set")
	}

	collectAfterIdle := func(t *testing.T, maxIdleTime time.Duration) error {
		t.Helper()
		database, err := sqlx.Open("mysql", dsn)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = database.Close() })
		configureStatisticsDB(database, maxIdleTime)

		ctx := context.Background()
		conn, err := database.Connx(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := conn.ExecContext(ctx, "SET SESSION wait_timeout = 3"); err != nil {
			t.Fatal(err)
		}
		if err := conn.Close(); err != nil {
			t.Fatal(err)
		}
		time.Sleep(5 * time.Second)

		// The first statement of a collection, on a dedicated connection.
		conn, err = database.Connx(ctx)
		if err != nil {
			return err
		}
		defer conn.Close()
		_, err = conn.ExecContext(ctx, "SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED")
		return err
	}

	t.Run("without an idle limit the closed connection is reused", func(t *testing.T) {
		// Linux reports driver.ErrBadConn ("driver: bad connection") as in
		// production; other platforms skip the driver's liveness check and fail
		// with a different error. Either way the reused connection must fail.
		err := collectAfterIdle(t, 0)
		if err == nil {
			t.Fatal("expected the connection closed by the server to fail")
		}
		t.Logf("reused connection failed as in production: %v", err)
	})
	t.Run("the statistics idle limit drops it first", func(t *testing.T) {
		if err := collectAfterIdle(t, time.Second); err != nil {
			t.Fatal(err)
		}
	})
}

func TestStatisticsDBIdleLimitIsBelowWaitTimeout(t *testing.T) {
	// Production MySQL wait_timeout is 28800 seconds (checked 2026-12-03).
	if statisticsConnMaxIdleTime <= 0 || statisticsConnMaxIdleTime >= time.Hour {
		t.Fatalf("idle limit %s must be positive and well below the 8-hour wait_timeout", statisticsConnMaxIdleTime)
	}
}
