from app.api.v1.utility import _aggregate, _status


def test_kpi_status_respects_direction_and_threshold() -> None:
    assert _status("water_kl_mt", 100, 95, 5)[0] == "met"
    assert _status("water_kl_mt", 100, 105, 5)[0] == "amber"
    assert _status("water_kl_mt", 100, 106, 5)[0] == "red"
    assert _status("renewable_energy_pct", 20, 22, 5)[0] == "met"
    assert _status("renewable_energy_pct", 20, 19, 5)[0] == "amber"


def test_zero_plan_does_not_divide_by_zero() -> None:
    status, variance, variance_pct = _status("leaks_count", 0, 1, 5)

    assert status == "red"
    assert variance == 1
    assert variance_pct is None


def test_ap_ratios_are_production_weighted_and_incomplete_totals_are_no_data() -> None:
    assert _aggregate([(10, 100), (20, 300)], weighted=True, expected_count=2) == 17.5
    assert _aggregate([(10, 100), (20, 300)], weighted=False, expected_count=2) == 30
    assert _aggregate([(10, 100), (None, 300)], weighted=False, expected_count=2) is None
    assert _aggregate([(10, None), (20, 300)], weighted=True, expected_count=2) is None
