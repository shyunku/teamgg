package statistics

import (
	"time"

	"github.com/jmoiron/sqlx"
)

// statisticsConnMaxIdleTime closes statistics connections that sit idle in the
// pool. Collections run every 12 to 24 hours, longer than MySQL's wait_timeout
// (8 hours in production), so a connection kept between them has already been
// closed by the server. database/sql does not retry the dedicated collection
// connection (Connx), so its first statement failed with "driver: bad
// connection" and the collection waited for the retry (#92). Dropping idle
// connections after a few minutes makes every collection start on a live one.
const statisticsConnMaxIdleTime = 5 * time.Minute

// ConfigureStatisticsDB bounds the analytical pool: each statistics repository
// holds at most one dedicated connection while collecting, so it does not need
// the general-purpose 100-connection default.
func ConfigureStatisticsDB(database *sqlx.DB) {
	configureStatisticsDB(database, statisticsConnMaxIdleTime)
}

func configureStatisticsDB(database *sqlx.DB, maxIdleTime time.Duration) {
	database.SetMaxIdleConns(3)
	database.SetMaxOpenConns(4)
	database.SetConnMaxIdleTime(maxIdleTime)
}
