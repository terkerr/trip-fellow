import logging

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.interval import IntervalTrigger

from app.services.weather.weather_service import run_weather_check_cycle

logger = logging.getLogger(__name__)

WEATHER_JOB_ID = "tripfellow_weather_tick"
WEATHER_INTERVAL_MINUTES = 15

scheduler = AsyncIOScheduler(timezone="UTC")


async def _weather_tick_job() -> None:
    try:
        stats = await run_weather_check_cycle()
        logger.info("Weather scheduler tick complete: %s", stats)
    except Exception:
        logger.exception("Unhandled error during weather scheduler tick.")


def start_weather_scheduler() -> None:
    """Start the background APScheduler interval job if not already running."""
    if scheduler.running:
        return
    scheduler.add_job(
        _weather_tick_job,
        trigger=IntervalTrigger(minutes=WEATHER_INTERVAL_MINUTES),
        id=WEATHER_JOB_ID,
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    scheduler.start()
    logger.info(
        "Weather scheduler started (interval=%s minutes, job_id=%s).",
        WEATHER_INTERVAL_MINUTES,
        WEATHER_JOB_ID,
    )


def stop_weather_scheduler() -> None:
    """Gracefully shut down the background APScheduler if running."""
    if not scheduler.running:
        return
    scheduler.shutdown(wait=False)
    logger.info("Weather scheduler stopped.")
