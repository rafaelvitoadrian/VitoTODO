use chrono::{DateTime, Duration, Local, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Utc};

use crate::models::{DueType, RecurrenceRule};

pub fn now_utc_ms() -> i64 {
    Utc::now().timestamp_millis()
}

pub fn local_today_from_utc_ms(now_utc_ms: i64) -> NaiveDate {
    let dt_utc = DateTime::<Utc>::from_timestamp_millis(now_utc_ms).unwrap_or_else(Utc::now);
    dt_utc.with_timezone(&Local).date_naive()
}

pub fn parse_date(date_str: &str) -> Result<NaiveDate, String> {
    NaiveDate::parse_from_str(date_str.trim(), "%Y-%m-%d")
        .map_err(|_| format!("Format tanggal tidak valid: {}", date_str))
}

pub fn parse_time(time_str: &str) -> Result<NaiveTime, String> {
    NaiveTime::parse_from_str(time_str.trim(), "%H:%M")
        .map_err(|_| format!("Format jam tidak valid: {}", time_str))
}

pub fn local_date_time_to_utc_ms(date_str: &str, time_str: &str) -> Result<i64, String> {
    let date = parse_date(date_str)?;
    let time = parse_time(time_str)?;
    let naive = NaiveDateTime::new(date, time);
    local_naive_to_utc_ms(naive)
}

pub fn local_naive_to_utc_ms(naive: NaiveDateTime) -> Result<i64, String> {
    // Handle DST ambiguity/gaps gracefully by falling back to earliest or latest valid offset.
    let local_dt = Local
        .from_local_datetime(&naive)
        .earliest()
        .or_else(|| Local.from_local_datetime(&naive).latest())
        .ok_or_else(|| "Waktu lokal tidak valid pada zona waktu saat ini.".to_string())?;
    Ok(local_dt.with_timezone(&Utc).timestamp_millis())
}

pub fn compute_relative_reminder_utc_ms(due_at_utc_ms: i64, offset_minutes: i64) -> Result<i64, String> {
    if offset_minutes < 0 {
        return Err("Offset pengingat tidak boleh negatif.".to_string());
    }
    Ok(due_at_utc_ms - offset_minutes * 60_000)
}

pub fn is_task_overdue(
    due_type: DueType,
    due_date: Option<&str>,
    due_at_utc: Option<i64>,
    completed_at_utc: Option<i64>,
    now_ms: i64,
) -> bool {
    if completed_at_utc.is_some() {
        return false;
    }
    match due_type {
        DueType::None => false,
        DueType::Date => {
            // Date-only deadlines become overdue starting the next local calendar day.
            let Some(date_str) = due_date else {
                return false;
            };
            let Ok(due) = parse_date(date_str) else {
                return false;
            };
            let today = local_today_from_utc_ms(now_ms);
            due < today
        }
        DueType::Datetime => match due_at_utc {
            Some(due_ms) => due_ms < now_ms,
            None => false,
        },
    }
}

pub fn validate_action_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("mailto:")
        || lower.starts_with("https://")
        || lower.starts_with("http://")
        || lower.starts_with("ms-outlook:")
    {
        Ok(trimmed.to_string())
    } else {
        Err("Format tautan harus diawali mailto:, https://, http://, atau ms-outlook:.".to_string())
    }
}

pub fn format_local_time_hhmm(utc_ms: i64) -> String {
    let dt_utc = DateTime::<Utc>::from_timestamp_millis(utc_ms).unwrap_or_else(Utc::now);
    let local = dt_utc.with_timezone(&Local);
    local.format("%H.%M").to_string()
}

pub fn format_local_due_short(
    due_type: DueType,
    due_date: Option<&str>,
    due_time: Option<&str>,
    now_ms: i64,
) -> String {
    match due_type {
        DueType::None => "Tanpa tenggat".to_string(),
        DueType::Date => {
            let Some(d) = due_date else {
                return "Tanpa tenggat".to_string();
            };
            format_date_label(d, now_ms)
        }
        DueType::Datetime => {
            let Some(d) = due_date else {
                return "Tanpa tenggat".to_string();
            };
            let day = format_date_label(d, now_ms);
            match due_time {
                Some(t) if !t.is_empty() => format!("{}, {}", day, t.replace(':', ".")),
                _ => day,
            }
        }
    }
}

fn format_date_label(date_str: &str, now_ms: i64) -> String {
    let Ok(d) = parse_date(date_str) else {
        return date_str.to_string();
    };
    let today = local_today_from_utc_ms(now_ms);
    let diff = (d - today).num_days();
    if diff == 0 {
        return "Hari ini".to_string();
    }
    if diff == 1 {
        return "Besok".to_string();
    }
    if diff == -1 {
        return "Kemarin".to_string();
    }
    let months = [
        "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
    ];
    let month_name = months[(d.month0() as usize).min(11)];
    use chrono::Datelike;
    format!("{} {} {}", d.day(), month_name, d.year())
}

pub fn compute_next_recurrence(
    due_type: DueType,
    due_date: Option<&str>,
    due_time: Option<&str>,
    rule: RecurrenceRule,
    now_ms: i64,
) -> Option<(String, Option<String>, Option<i64>)> {
    let step_days = match rule {
        RecurrenceRule::None => return None,
        RecurrenceRule::Daily => 1,
        RecurrenceRule::Weekly => 7,
    };

    let base_date = parse_date(due_date?).ok()?;
    let today = local_today_from_utc_ms(now_ms);
    let step = Duration::days(step_days);

    match due_type {
        DueType::None => None,
        DueType::Date => {
            let mut next_date = base_date + step;
            // Skip past calendar dates so completing an overdue task spawns one future occurrence.
            while next_date <= today {
                next_date += step;
            }
            Some((next_date.format("%Y-%m-%d").to_string(), None, None))
        }
        DueType::Datetime => {
            let time_str = due_time?;
            let parsed_time = parse_time(time_str).ok()?;
            let mut next_date = base_date + step;
            loop {
                let naive = NaiveDateTime::new(next_date, parsed_time);
                let candidate_utc = local_naive_to_utc_ms(naive).ok()?;
                if candidate_utc > now_ms {
                    return Some((
                        next_date.format("%Y-%m-%d").to_string(),
                        Some(time_str.to_string()),
                        Some(candidate_utc),
                    ));
                }
                next_date += step;
            }
        }
    }
}
