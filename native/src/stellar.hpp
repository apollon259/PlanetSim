#pragma once
// Leuchtkraftentwicklung des Zentralsterns über das VPLanet-Modul STELLAR
// (Barnes et al. 2020, MIT-Lizenz) mit den Baraffe-et-al.-2015-Sternmodellen.
// Gültig für 0,08 bis 1,35 Sonnenmassen.
#include <vector>

struct StarTrack {
    double massSun = 1, startAgeGyr = .03;
    std::vector<double> ageGyr, luminositySun, teffK; // ageGyr ab Ende der Akkretion
    double luminosity(double ageGyr) const;            // in Sonnenleuchtkräften
    double teff(double ageGyr) const;
};
StarTrack starTrack(double massSun, double spanGyr);
