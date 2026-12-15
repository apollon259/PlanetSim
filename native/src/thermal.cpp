#include "thermal.hpp"
#include <algorithm>
#include <cmath>

namespace {
constexpr double pi = 3.14159265358979323846, bigG = 6.67428e-11, gyr = 3.15576e16, km = 1e3;
// ---- Erdkonstanten aus vplanet-src/src/thermint.h ---------------------------
constexpr double EMASS = 5.9742e24, EMASSMAN = .6712 * EMASS, EMASSCORE = .325 * EMASS, EMASSIC = 9.9124e22;
constexpr double ERADIUS = 6371 * km, ERMAN = 6371 * km, ERCORE = 3481 * km, ERICB = 1221 * km;
constexpr double EDMAN = ERADIUS - ERCORE;
constexpr double EVOL = 4. / 3 * pi * ERADIUS * ERADIUS * ERADIUS, EVOLCORE = 4. / 3 * pi * ERCORE * ERCORE * ERCORE,
                 EVOLIC = 4. / 3 * pi * ERICB * ERICB * ERICB, EVOLMAN = EVOL - EVOLCORE;
constexpr double EDENSMAN = EMASSMAN / EVOLMAN, EDENSCORE = EMASSCORE / EVOLCORE, EDENSIC = EMASSIC / EVOLIC;
constexpr double GRAVSURF = 9.8, GRAVUMAN = 10.5, GRAVLMAN = 10.5, GRAVCMB = 10.6;
constexpr double SPECHEATMAN = 1265, SPECHEATCORE = 840, THERMEXPANMAN = 3e-5;
constexpr double THERMCONDUMAN = 4.2, THERMCONDLMAN = 10;
constexpr double SPECLATENTICB = 750e3, SPECLATENTMAN = 320e3, SPECPOWGRAVIC = 3e5;
constexpr double RACRIT = 660, CONVEXPON = 1. / 3;
constexpr double ACTVISCMAN = 3e5, ACTSHMODMAN = 2e5, STIFFNESS = 1.71e13, SHMODREF = 1e6, VISCREF = 6e7,
                 DYNAMVISCREF = 1.5e9, VISCJUMPMAN = 2.4, VISCJUMPMMAN = 10;
constexpr double VISCMELTB = 2.5, VISCMELTPHIS = .8, VISCMELTDELTA = 6, VISCMELTGAMMA = 6, VISCMELTXI = 5e-4;
constexpr double ASOLIDUS = -1.160e-16, BSOLIDUS = 1.708e-9, CSOLIDUS = -9.074e-3, DSOLIDUS = 1.993e4,
                 DTLIQMAN = 500;
constexpr double DLIND = 7000 * km, TREFLIND = 5451.6, DVLIQDTEMP = 8e17, ERUPTEFF = .1;
constexpr double ADGRADMAN = .5 / km, DADCORE = 6340 * km, GRUNEISEN = 1.3;
constexpr double ADJUMPM2UM = .7, ADJUMPM2LM = 1.3, ADJUMPC2CMB = .8, GASCONSTANT = 8.3144621;
// Zentraldruck der Erde in Magrathea (0,325 Erdmassen Kern, 0,675 Mantel, 300 K):
// Bezugspunkt der Kernschmelzkurve.
constexpr double earthCentralGPa = 434.35;

// Schmelzkurve von Eisen nach Anzellini et al. 2013 (Simon-Glatzel-Form).
double ironMelting(double gpa) { return gpa <= 5.2 ? 1811 : 1991 * pow((gpa - 5.2) / 27.39 + 1, 1 / 2.38); }

struct Scaled {
    double R, Rc, D, Mm, Mc, rhoM, rhoC, rhoIC, gUM, gLM, gCMB, kappa, areaSurf, areaCMB, dvLiq;
    double solidusScale, adGrad, stiffness, dAd, dLind, trefLind;
};
Scaled scale(const ThermalBody &b) {
    Scaled s{};
    s.R = b.rockRadius;
    s.Rc = b.coreRadius;
    s.D = s.R - s.Rc;
    s.Mm = b.mantleMass;
    s.Mc = b.coreMass;
    double volMan = 4. / 3 * pi * (pow(s.R, 3) - pow(s.Rc, 3)), volCore = 4. / 3 * pi * pow(s.Rc, 3);
    s.rhoM = s.Mm / volMan;
    s.rhoC = s.Mc / std::max(volCore, 1.);
    s.rhoIC = EDENSIC * s.rhoC / EDENSCORE;
    double gRef = bigG * (EMASSMAN + EMASSCORE) / (ERADIUS * ERADIUS);
    double gRatio = (bigG * (s.Mm + s.Mc) / (s.R * s.R)) / gRef;
    double cmbRef = bigG * EMASSCORE / (ERCORE * ERCORE);
    double cmbRatio = s.Mc > 0 ? (bigG * s.Mc / (s.Rc * s.Rc)) / cmbRef : 0;
    s.gUM = GRAVUMAN * gRatio;
    s.gLM = GRAVLMAN * gRatio;
    s.gCMB = GRAVCMB * cmbRatio;
    s.kappa = THERMCONDUMAN / (s.rhoM * SPECHEATMAN);
    s.areaSurf = 4 * pi * s.R * s.R;
    s.areaCMB = 4 * pi * s.Rc * s.Rc;
    s.dvLiq = DVLIQDTEMP * volMan / EVOLMAN;
    // Gleicher Solidus bei gleichem Druck: Tiefe in Erdtiefe umrechnen.
    s.solidusScale = (s.rhoM * s.gUM) / (EDENSMAN * GRAVUMAN);
    s.adGrad = ADGRADMAN * s.gUM / GRAVUMAN;
    s.stiffness = STIFFNESS * (s.rhoM * s.gUM * s.R) / (EDENSMAN * GRAVUMAN * ERADIUS);
    // Adiabatische und Lindemann-Längenskala des Kerns ~ (G rho)^-1/2 (Labrosse 2015).
    double lengthRatio = s.rhoC > 0 ? sqrt(EDENSCORE / s.rhoC) : 1;
    s.dAd = DADCORE * lengthRatio;
    s.dLind = DLIND * lengthRatio;
    s.trefLind = TREFLIND * ironMelting(b.centralGPa) / ironMelting(earthCentralGPa);
    return s;
}
double solidus(const Scaled &s, double depth) {
    double r = ERMAN - std::min(s.solidusScale * std::max(depth, 0.), EDMAN);
    return ASOLIDUS * r * r * r + BSOLIDUS * r * r + CSOLIDUS * r + DSOLIDUS;
}
double meltFactor(double fmelt) {
    double bigphi = fmelt / VISCMELTPHIS;
    double bigf = (1 - VISCMELTXI) *
                  erf(sqrt(pi) / (2 * (1 - VISCMELTXI)) * bigphi * (1 + pow(bigphi, VISCMELTGAMMA)));
    bigf = std::min(bigf, 1 - 1e-12);
    return (1 + pow(bigphi, VISCMELTDELTA)) / pow(1 - bigf, VISCMELTB * VISCMELTPHIS);
}
struct Rates {
    double dTMan, dTCore;
};
Rates rates(const ThermalBody &b, const Scaled &s, ThermalState &st, double t, double tSurf, bool wet) {
    st.tUMan = ADJUMPM2UM * st.tMan;
    double tLMan = ADJUMPM2LM * st.tMan;
    st.tCMB = ADJUMPC2CMB * st.tCore;
    double jumpU = std::max(1., fabs(st.tUMan - tSurf)), signU = st.tUMan >= tSurf ? 1 : -1;
    double jumpL = std::max(1., fabs(st.tCMB - tLMan)), signL = st.tCMB >= tLMan ? 1 : -1;
    double arr = exp(ACTVISCMAN / (GASCONSTANT * st.tUMan));
    // Regime: Verhältnis von thermischer Auftriebsspannung zur Reibungsfestigkeit
    // der Lithosphäre (Moresi & Solomatov 1998), Reibung durch Wasser gesenkt
    // (Korenaga 2010). Schwellen auf Erde (nass: mobil) und Venus (trocken:
    // starr) abgestimmt. Ein Magmaozean liegt vor, wenn der obere Mantel über
    // dem Liquidus an der Oberfläche liegt.
    double friction = wet ? .15 : .6;
    st.plateIndex = THERMEXPANMAN * jumpU / friction;
    bool magmaOcean = !b.fixedMobileLid && st.tUMan >= solidus(s, 0) + DTLIQMAN;
    bool mobile = b.fixedMobileLid || magmaOcean || st.plateIndex >= .2;
    // Wärmeabgabe unter starrer Kruste relativ zur mobilen Grenzschicht nach
    // Solomatov & Moresi 2000: q = 0,53 k (R T^2/E)^(4/3) (alpha g/(kappa nu))^(1/3).
    // THERMINT nutzt dafür den festen Faktor 1/25; die Skalierung hängt von der
    // Innentemperatur ab und regelt kleine Körper wie Mond und Mars realistischer.
    double stagnant = std::min(1., .53 * pow(RACRIT, CONVEXPON) *
                                       pow(GASCONSTANT * st.tUMan * st.tUMan / (ACTVISCMAN * jumpU), 4. / 3));
    // Unter einer starren Kruste liegt das konvektierende Mantelmaterial an der
    // Krustenunterkante; dort gilt der Solidus. Bei mobilen Platten an der
    // Unterkante der Grenzschicht wie in THERMINT.
    double meltDepthFactor = mobile ? 1. : 1. / stagnant;
    double mfU = 1, mfL = 1, fU = 0, fL = 0, viscU = 0, viscL = 0, tsolU = 0, meltTop = 0;
    for (int loop = 0; loop < 2; loop++) {
        viscU = VISCREF * arr / mfU;
        viscL = VISCREF * arr * VISCJUMPMAN / mfL;
        st.blUMan = pow(RACRIT * viscU * s.kappa / (THERMEXPANMAN * s.gUM * jumpU), CONVEXPON);
        st.blLMan = s.D * pow(RACRIT * viscL * s.kappa / (THERMEXPANMAN * s.gLM * jumpL * pow(s.D, 3)), CONVEXPON);
        st.blLMan = std::min(st.blLMan, .45 * s.D);
        st.blUMan = std::min(st.blUMan, .45 * s.D);
        meltTop = std::min(st.blUMan * meltDepthFactor, .9 * s.D);
        tsolU = solidus(s, meltTop);
        double tsolL = solidus(s, s.D - st.blLMan);
        fU = std::clamp((st.tUMan - tsolU) / DTLIQMAN, 0., 1.);
        fL = std::clamp((tLMan - tsolL) / DTLIQMAN, 0., 1.);
        mfU = meltFactor(fU);
        mfL = meltFactor(fL);
    }
    viscU = VISCREF * arr / mfU;
    st.viscUMan = viscU;
    st.fMeltUMan = fU;
    // Untergrenze der Schmelzzone: Schnitt von Adiabate und Solidus unterhalb der Grenzschicht.
    double depthMelt = 0;
    if (fU > 0) {
        double lo = meltTop, hi = s.D;
        auto excess = [&](double z) { return st.tUMan + s.adGrad * (z - meltTop) - solidus(s, z); };
        if (excess(hi) > 0)
            depthMelt = hi;
        else {
            for (int i = 0; i < 60; i++) {
                double mid = .5 * (lo + hi);
                (excess(mid) > 0 ? lo : hi) = mid;
            }
            depthMelt = .5 * (lo + hi);
        }
    }
    double tJumpMelt = depthMelt > 0 ? solidus(s, depthMelt) - tSurf - s.adGrad * depthMelt : 0;
    double meltFlux = 1.16 * s.kappa * s.areaSurf / st.blUMan * s.rhoM * fU;
    double hfluxU = THERMCONDUMAN * signU * jumpU / st.blUMan;
    double hfluxL = THERMCONDLMAN * signL * jumpL / st.blLMan;
    st.radMan = b.mantleRadiogenic ? b.mantleRadiogenic(t) : 0;
    st.radCore = b.coreRadiogenic ? b.coreRadiogenic(t) : 0;
    // Gezeitenheizung DB15 (VPLanet body.c fdK2Man, fdImK2ManThermint; eqtide.c fdPowerEqtideDB15)
    st.tidal = 0;
    if (b.hostMass > 0 && b.eccentricity > 0 && b.semiMajor > 0) {
        double shmod = SHMODREF * exp(ACTSHMODMAN / (GASCONSTANT * st.tUMan)) / mfU;
        double dynVisc = DYNAMVISCREF * arr / mfU;
        double n = sqrt(bigG * (b.hostMass + s.Mm + s.Mc) / pow(b.semiMajor, 3));
        double k2 = 1.5 / (1 + 9.5 * shmod / s.stiffness);
        double q = dynVisc * n / shmod;
        double imk2 = -(57. / 4) * dynVisc * n / (s.stiffness * (1 + pow(1.5 * q / k2, 2)));
        st.tidal = -10.5 * imk2 * pow(bigG, 1.5) * pow(b.hostMass, 2.5) * pow(s.R, 5) *
                   b.eccentricity * b.eccentricity * pow(b.semiMajor, -7.5);
    }
    // Wärmerohr nach Moore & Webb 2013, wenn vulkanischer Wärmetransport die
    // Leitung durch ein starres Lid deutlich übersteigt.
    double conductiveLid = s.areaSurf * hfluxU * stagnant;
    double volcanic = .9 * meltFlux * SPECHEATMAN * std::max(0., tJumpMelt);
    double pref = 1, eruptEff = ERUPTEFF;
    if (b.fixedMobileLid)
        st.regime = Regime::MobileLid;
    else if (magmaOcean)
        st.regime = Regime::MagmaOcean;
    else if (mobile)
        st.regime = Regime::MobileLid;
    else if (fU > .02 && volcanic > 2 * conductiveLid)
        st.regime = Regime::HeatPipe;
    else if (st.plateIndex >= .1)
        st.regime = Regime::Episodic;
    else
        st.regime = Regime::StagnantLid;
    switch (st.regime) {
    case Regime::StagnantLid:
        pref = stagnant;
        break;
    case Regime::HeatPipe:
        pref = stagnant;
        eruptEff = .9;
        break;
    case Regime::Episodic: {
        double cycle = t / b.overturnPeriodGyr + b.overturnPhase;
        pref = cycle - floor(cycle) < .12 ? 1. : stagnant;
        break;
    }
    default:
        break;
    }
    st.meltFlux = meltFlux;
    st.hflowUMan = pref * s.areaSurf * hfluxU;
    st.hflowMelt = eruptEff * meltFlux * SPECHEATMAN * tJumpMelt;
    st.hflowCMB = s.areaCMB * hfluxL;
    st.lidThickness = std::min(pref < 1 ? THERMCONDUMAN * jumpU / (pref * hfluxU) : st.blUMan, s.D);
    double balance = st.hflowUMan + st.hflowMelt - st.hflowCMB - st.radMan - st.tidal;
    double heatCap = s.Mm * SPECHEATMAN;
    double dTMan = -balance / heatCap;
    if (dTMan < 0) // Latente Wärme der erstarrenden Mantelschmelze (THERMINT fdHflowLatentMan)
        dTMan = -balance / (heatCap + s.dvLiq * s.rhoM * SPECLATENTMAN);
    // Innerer Kern nach THERMINT fdRIC und fdDRICDTCMB (ohne Liquidusabsenkung)
    double tCen = s.trefLind;
    double tFeCMB = s.trefLind * exp(-2 * (1 - 1 / (3 * GRUNEISEN)) * pow(s.Rc / s.dLind, 2));
    double ad2 = s.Rc > 0 ? pow(s.dAd / s.Rc, 2) : 0;
    double num = 1 + ad2 * log(st.tCMB / tCen), den = 1 + ad2 * log(tFeCMB / tCen);
    st.ric = s.Rc > 0 && num / den > 0 ? std::min(s.Rc * sqrt(num / den), s.Rc) : 0;
    double dRicDTcmb = st.ric > 0 ? .5 * s.dAd * s.dAd / st.ric / st.tCMB / den : 0;
    double coreCap = s.Mc * SPECHEATCORE - 4 * pi * st.ric * st.ric * s.rhoIC * ADJUMPC2CMB * dRicDTcmb *
                                               (SPECLATENTICB + SPECPOWGRAVIC);
    double dTCore = s.Mc > 0 ? (-st.hflowCMB + st.radCore) / coreCap : 0;
    st.rayleigh = signU * THERMEXPANMAN * s.gUM * (jumpU + jumpL) * pow(s.D, 3) / (s.kappa * viscU * VISCJUMPMMAN);
    st.surfaceFlux = (st.hflowUMan + st.hflowMelt) / s.areaSurf;
    // Hydrosphäre: leitende Eisschale über flüssigem Wasser (Wärmeleitfähigkeit
    // von Eis k = 567/T, Klinger 1980), Konvektion ab Ra > 1e6 (McKinnon 1999).
    st.ice = IceRegime::None;
    st.oceanThickness = st.iceShell = 0;
    if (b.hydroThickness > 0) {
        double area = 4 * pi * pow(s.R + b.hydroThickness, 2);
        // Wärme aus dem Gesteinskörper; Gezeitenreibung im Eis selbst folgt mit den Eisprozessen.
        double q = std::max(1e-4, (st.hflowUMan + st.hflowMelt) / area);
        double liquidRange = std::max(0., b.hydroThickness - b.highPressureIce);
        if (tSurf >= 273.15) {
            st.oceanThickness = liquidRange;
        } else {
            double shell = 567 / q * log(273.15 / std::max(tSurf, 20.));
            if (shell >= liquidRange) {
                st.ice = IceRegime::Frozen;
                st.iceShell = liquidRange;
            } else {
                st.iceShell = shell;
                st.oceanThickness = liquidRange - shell;
                double ra = 920 * b.surfaceGravity * 1.6e-4 * (273.15 - tSurf) * pow(shell, 3) / (1e-6 * 1e14);
                st.ice = ra > 1e6 ? IceRegime::Convective : IceRegime::Conductive;
            }
        }
    }
    return {dTMan, dTCore};
}
} // namespace

const char *regimeName(Regime r) {
    switch (r) {
    case Regime::MagmaOcean:
        return "Magmaozean";
    case Regime::MobileLid:
        return "Mobile Platten";
    case Regime::Episodic:
        return "Episodische Lidumwälzung";
    case Regime::StagnantLid:
        return "Starre Kruste";
    case Regime::HeatPipe:
        return "Wärmerohr-Vulkanismus";
    }
    return "";
}
const char *iceRegimeName(IceRegime r) {
    switch (r) {
    case IceRegime::Conductive:
        return "Leitende Eisschale über Ozean";
    case IceRegime::Convective:
        return "Konvektive Eisschale über Ozean";
    case IceRegime::Frozen:
        return "Durchgefrorene Eisschicht";
    default:
        return "Keine Eisschale";
    }
}

void evaluate(const ThermalBody &b, ThermalState &s, double t, double surfaceK, bool wet) {
    rates(b, scale(b), s, t, surfaceK, wet);
}

void advance(const ThermalBody &b, ThermalState &st, double t0, double t1,
             const std::function<double(double)> &surfaceK, const std::function<bool(double)> &wet) {
    Scaled s = scale(b);
    double t = t0;
    while (t < t1 - 1e-12) {
        ThermalState probe = st;
        Rates k1 = rates(b, s, probe, t, surfaceK(t), wet(t));
        double fastest = std::max({fabs(k1.dTMan), fabs(k1.dTCore), 1e-30}) * gyr; // K/Gyr
        double dt = std::min({t1 - t, .002, 4. / fastest});
        dt = std::max(dt, std::min(t1 - t, 1e-7));
        // Mittelpunktverfahren zweiter Ordnung
        ThermalState mid = st;
        mid.tMan += .5 * dt * gyr * k1.dTMan;
        mid.tCore += .5 * dt * gyr * k1.dTCore;
        Rates k2 = rates(b, s, mid, t + .5 * dt, surfaceK(t + .5 * dt), wet(t + .5 * dt));
        st.tMan += dt * gyr * k2.dTMan;
        st.tCore += dt * gyr * k2.dTCore;
        t += dt;
    }
    rates(b, s, st, t1, surfaceK(t1), wet(t1));
}

ThermalBody thermintEarth() {
    ThermalBody b;
    b.rockRadius = ERADIUS;
    b.coreRadius = ERCORE;
    b.mantleMass = EMASSMAN;
    b.coreMass = EMASSCORE;
    b.centralGPa = earthCentralGPa;
    b.fixedMobileLid = true;
    return b;
}
