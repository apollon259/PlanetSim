@echo off
rem Baut die GNU Scientific Library 2.9 aus third_party\gsl-src als statische Bibliothek.
rem Aufruf aus build.cmd mit eingerichteter Visual-Studio-Umgebung. Ziel: %1\gsl.lib
rem config.h und sources.txt in diesem Ordner ersetzen das configure-Skript unter Windows.
setlocal
set "OUT=%~f1"
if exist "%OUT%\gsl.lib" exit /b 0
if not exist "%OUT%\include\gsl" mkdir "%OUT%\include\gsl"
for /r "%~dp0..\gsl-src" %%H in (gsl_*.h) do copy /y "%%H" "%OUT%\include\gsl\" >nul
set "GSLFLAGS=/nologo /c /O2 /MT /MP /w /DNDEBUG /DHAVE_CONFIG_H /D_CRT_SECURE_NO_WARNINGS /I"%~dp0." /I"%OUT%\include" /I."
pushd "%~dp0..\gsl-src"
if not exist "%OUT%\obj\block" mkdir "%OUT%\obj\block"
cl %GSLFLAGS% /Fo"%OUT%\obj\block\\" block\init.c block\file.c block\block.c || goto fail
if not exist "%OUT%\obj\blas" mkdir "%OUT%\obj\blas"
cl %GSLFLAGS% /Fo"%OUT%\obj\blas\\" blas\blas.c || goto fail
if not exist "%OUT%\obj\bspline" mkdir "%OUT%\obj\bspline"
cl %GSLFLAGS% /Fo"%OUT%\obj\bspline\\" bspline\bspline.c bspline\eval.c bspline\gram.c bspline\greville.c bspline\integ.c bspline\interp.c bspline\ls.c bspline\old.c bspline\inline.c || goto fail
if not exist "%OUT%\obj\bst" mkdir "%OUT%\obj\bst"
cl %GSLFLAGS% /Fo"%OUT%\obj\bst\\" bst\avl.c bst\bst.c bst\rb.c bst\trav.c || goto fail
if not exist "%OUT%\obj\complex" mkdir "%OUT%\obj\complex"
cl %GSLFLAGS% /Fo"%OUT%\obj\complex\\" complex\math.c complex\inline.c || goto fail
if not exist "%OUT%\obj\cheb" mkdir "%OUT%\obj\cheb"
cl %GSLFLAGS% /Fo"%OUT%\obj\cheb\\" cheb\deriv.c cheb\eval.c cheb\init.c cheb\integ.c || goto fail
if not exist "%OUT%\obj\dd" mkdir "%OUT%\obj\dd"
cl %GSLFLAGS% /Fo"%OUT%\obj\dd\\" dd\dd.c || goto fail
if not exist "%OUT%\obj\dht" mkdir "%OUT%\obj\dht"
cl %GSLFLAGS% /Fo"%OUT%\obj\dht\\" dht\dht.c || goto fail
if not exist "%OUT%\obj\diff" mkdir "%OUT%\obj\diff"
cl %GSLFLAGS% /Fo"%OUT%\obj\diff\\" diff\diff.c || goto fail
if not exist "%OUT%\obj\deriv" mkdir "%OUT%\obj\deriv"
cl %GSLFLAGS% /Fo"%OUT%\obj\deriv\\" deriv\cand.c deriv\deriv.c deriv\deriv_old.c deriv\directionaldiff.c deriv\gradient.c deriv\jacobian.c || goto fail
if not exist "%OUT%\obj\eigen" mkdir "%OUT%\obj\eigen"
cl %GSLFLAGS% /Fo"%OUT%\obj\eigen\\" eigen\jacobi.c eigen\symm.c eigen\symmv.c eigen\nonsymm.c eigen\nonsymmv.c eigen\herm.c eigen\hermv.c eigen\gensymm.c eigen\gensymmv.c eigen\genherm.c eigen\genhermv.c eigen\gen.c eigen\genv.c eigen\sort.c eigen\francis.c eigen\schur.c || goto fail
if not exist "%OUT%\obj\err" mkdir "%OUT%\obj\err"
cl %GSLFLAGS% /Fo"%OUT%\obj\err\\" err\error.c err\stream.c err\message.c err\strerror.c || goto fail
if not exist "%OUT%\obj\fft" mkdir "%OUT%\obj\fft"
cl %GSLFLAGS% /Fo"%OUT%\obj\fft\\" fft\dft.c fft\fft.c || goto fail
if not exist "%OUT%\obj\filter" mkdir "%OUT%\obj\filter"
cl %GSLFLAGS% /Fo"%OUT%\obj\filter\\" filter\gaussian.c filter\impulse.c filter\median.c filter\rmedian.c || goto fail
if not exist "%OUT%\obj\fit" mkdir "%OUT%\obj\fit"
cl %GSLFLAGS% /Fo"%OUT%\obj\fit\\" fit\linear.c || goto fail
if not exist "%OUT%\obj\histogram" mkdir "%OUT%\obj\histogram"
cl %GSLFLAGS% /Fo"%OUT%\obj\histogram\\" histogram\add.c histogram\get.c histogram\init.c histogram\params.c histogram\reset.c histogram\file.c histogram\pdf.c histogram\add2d.c histogram\get2d.c histogram\init2d.c histogram\params2d.c histogram\reset2d.c histogram\file2d.c histogram\pdf2d.c histogram\calloc_range.c histogram\calloc_range2d.c histogram\copy.c histogram\copy2d.c histogram\maxval.c histogram\maxval2d.c histogram\oper.c histogram\oper2d.c histogram\stat.c histogram\stat2d.c || goto fail
if not exist "%OUT%\obj\ieee-utils" mkdir "%OUT%\obj\ieee-utils"
cl %GSLFLAGS% /Fo"%OUT%\obj\ieee-utils\\" ieee-utils\print.c ieee-utils\make_rep.c ieee-utils\env.c ieee-utils\fp.c ieee-utils\read.c || goto fail
if not exist "%OUT%\obj\integration" mkdir "%OUT%\obj\integration"
cl %GSLFLAGS% /Fo"%OUT%\obj\integration\\" integration\qk15.c integration\qk21.c integration\qk31.c integration\qk41.c integration\qk51.c integration\qk61.c integration\qk.c integration\qng.c integration\qag.c integration\qags.c integration\qagp.c integration\workspace.c integration\qcheb.c integration\qawc.c integration\qmomo.c integration\qaws.c integration\qmomof.c integration\qawo.c integration\qawf.c integration\glfixed.c integration\cquad.c integration\fixed.c integration\chebyshev.c integration\chebyshev2.c integration\legendre.c integration\hermite.c integration\laguerre.c integration\gegenbauer.c integration\jacobi.c integration\exponential.c integration\lebedev.c integration\rational.c integration\romberg.c || goto fail
if not exist "%OUT%\obj\interpolation" mkdir "%OUT%\obj\interpolation"
cl %GSLFLAGS% /Fo"%OUT%\obj\interpolation\\" interpolation\accel.c interpolation\akima.c interpolation\cspline.c interpolation\interp.c interpolation\linear.c interpolation\spline.c interpolation\poly.c interpolation\steffen.c interpolation\inline.c interpolation\interp2d.c interpolation\bilinear.c interpolation\bicubic.c interpolation\spline2d.c || goto fail
if not exist "%OUT%\obj\linalg" mkdir "%OUT%\obj\linalg"
cl %GSLFLAGS% /Fo"%OUT%\obj\linalg\\" linalg\cod.c linalg\condest.c linalg\invtri.c linalg\invtri_complex.c linalg\multiply.c linalg\exponential.c linalg\tridiag.c linalg\lu.c linalg\lu_band.c linalg\luc.c linalg\hh.c linalg\ql.c linalg\qr.c linalg\qr_band.c linalg\qrc.c linalg\qrpt.c linalg\qr_ud.c linalg\qr_ur.c linalg\qr_uu.c linalg\qr_uz.c linalg\rqr.c linalg\rqrc.c linalg\lq.c linalg\ptlq.c linalg\svd.c linalg\householder.c linalg\householdercomplex.c linalg\hessenberg.c linalg\hesstri.c linalg\cholesky.c linalg\choleskyc.c linalg\mcholesky.c linalg\pcholesky.c linalg\cholesky_band.c linalg\ldlt.c linalg\ldlt_band.c linalg\symmtd.c linalg\hermtd.c linalg\bidiag.c linalg\balance.c linalg\balancemat.c linalg\inline.c linalg\trimult.c linalg\trimult_complex.c || goto fail
if not exist "%OUT%\obj\matrix" mkdir "%OUT%\obj\matrix"
cl %GSLFLAGS% /Fo"%OUT%\obj\matrix\\" matrix\init.c matrix\matrix.c matrix\file.c matrix\rowcol.c matrix\swap.c matrix\copy.c matrix\minmax.c matrix\prop.c matrix\oper.c matrix\getset.c matrix\view.c matrix\submatrix.c || goto fail
if not exist "%OUT%\obj\min" mkdir "%OUT%\obj\min"
cl %GSLFLAGS% /Fo"%OUT%\obj\min\\" min\fsolver.c min\golden.c min\brent.c min\convergence.c min\bracketing.c min\quad_golden.c || goto fail
if not exist "%OUT%\obj\monte" mkdir "%OUT%\obj\monte"
cl %GSLFLAGS% /Fo"%OUT%\obj\monte\\" monte\miser.c monte\plain.c monte\vegas.c || goto fail
if not exist "%OUT%\obj\multifit" mkdir "%OUT%\obj\multifit"
cl %GSLFLAGS% /Fo"%OUT%\obj\multifit\\" multifit\gcv.c multifit\multilinear.c multifit\multiwlinear.c multifit\work.c multifit\lmniel.c multifit\lmder.c multifit\fsolver.c multifit\fdfsolver.c multifit\fdfridge.c multifit\fdjac.c multifit\convergence.c multifit\gradient.c multifit\covar.c multifit\multirobust.c multifit\robust_wfun.c multifit\multireg.c || goto fail
if not exist "%OUT%\obj\multifit_nlinear" mkdir "%OUT%\obj\multifit_nlinear"
cl %GSLFLAGS% /Fo"%OUT%\obj\multifit_nlinear\\" multifit_nlinear\cholesky.c multifit_nlinear\convergence.c multifit_nlinear\covar.c multifit_nlinear\dogleg.c multifit_nlinear\fdf.c multifit_nlinear\fdfvv.c multifit_nlinear\fdjac.c multifit_nlinear\lm.c multifit_nlinear\mcholesky.c multifit_nlinear\qr.c multifit_nlinear\scaling.c multifit_nlinear\subspace2D.c multifit_nlinear\svd.c multifit_nlinear\trust.c || goto fail
if not exist "%OUT%\obj\multilarge" mkdir "%OUT%\obj\multilarge"
cl %GSLFLAGS% /Fo"%OUT%\obj\multilarge\\" multilarge\multilarge.c multilarge\normal.c multilarge\tsqr.c || goto fail
if not exist "%OUT%\obj\multilarge_nlinear" mkdir "%OUT%\obj\multilarge_nlinear"
cl %GSLFLAGS% /Fo"%OUT%\obj\multilarge_nlinear\\" multilarge_nlinear\cgst.c multilarge_nlinear\cholesky.c multilarge_nlinear\convergence.c multilarge_nlinear\dogleg.c multilarge_nlinear\dummy.c multilarge_nlinear\fdf.c multilarge_nlinear\lm.c multilarge_nlinear\mcholesky.c multilarge_nlinear\scaling.c multilarge_nlinear\subspace2D.c multilarge_nlinear\trust.c || goto fail
if not exist "%OUT%\obj\multimin" mkdir "%OUT%\obj\multimin"
cl %GSLFLAGS% /Fo"%OUT%\obj\multimin\\" multimin\fdfminimizer.c multimin\steepest_descent.c multimin\conjugate_fr.c multimin\conjugate_pr.c multimin\convergence.c multimin\diff.c multimin\vector_bfgs.c multimin\vector_bfgs2.c multimin\fminimizer.c multimin\simplex.c multimin\simplex2.c || goto fail
if not exist "%OUT%\obj\multiroots" mkdir "%OUT%\obj\multiroots"
cl %GSLFLAGS% /Fo"%OUT%\obj\multiroots\\" multiroots\fdjac.c multiroots\fsolver.c multiroots\fdfsolver.c multiroots\convergence.c multiroots\newton.c multiroots\gnewton.c multiroots\dnewton.c multiroots\broyden.c multiroots\hybrid.c multiroots\hybridj.c || goto fail
if not exist "%OUT%\obj\ntuple" mkdir "%OUT%\obj\ntuple"
cl %GSLFLAGS% /Fo"%OUT%\obj\ntuple\\" ntuple\ntuple.c || goto fail
if not exist "%OUT%\obj\ode-initval" mkdir "%OUT%\obj\ode-initval"
cl %GSLFLAGS% /Fo"%OUT%\obj\ode-initval\\" ode-initval\control.c ode-initval\cstd.c ode-initval\cscal.c ode-initval\evolve.c ode-initval\step.c ode-initval\rk2.c ode-initval\rk2imp.c ode-initval\rk2simp.c ode-initval\rk4.c ode-initval\rk4imp.c ode-initval\rkf45.c ode-initval\rk8pd.c ode-initval\rkck.c ode-initval\bsimp.c ode-initval\gear1.c ode-initval\gear2.c || goto fail
if not exist "%OUT%\obj\ode-initval2" mkdir "%OUT%\obj\ode-initval2"
cl %GSLFLAGS% /Fo"%OUT%\obj\ode-initval2\\" ode-initval2\control.c ode-initval2\cstd.c ode-initval2\cscal.c ode-initval2\evolve.c ode-initval2\step.c ode-initval2\rk2.c ode-initval2\rk2imp.c ode-initval2\rk4.c ode-initval2\rk4imp.c ode-initval2\rkf45.c ode-initval2\rk8pd.c ode-initval2\rkck.c ode-initval2\bsimp.c ode-initval2\rk1imp.c ode-initval2\msadams.c ode-initval2\msbdf.c ode-initval2\driver.c || goto fail
if not exist "%OUT%\obj\permutation" mkdir "%OUT%\obj\permutation"
cl %GSLFLAGS% /Fo"%OUT%\obj\permutation\\" permutation\init.c permutation\file.c permutation\permutation.c permutation\permute.c permutation\canonical.c permutation\inline.c || goto fail
if not exist "%OUT%\obj\combination" mkdir "%OUT%\obj\combination"
cl %GSLFLAGS% /Fo"%OUT%\obj\combination\\" combination\init.c combination\file.c combination\combination.c combination\inline.c || goto fail
if not exist "%OUT%\obj\multiset" mkdir "%OUT%\obj\multiset"
cl %GSLFLAGS% /Fo"%OUT%\obj\multiset\\" multiset\init.c multiset\file.c multiset\multiset.c multiset\inline.c || goto fail
if not exist "%OUT%\obj\poly" mkdir "%OUT%\obj\poly"
cl %GSLFLAGS% /Fo"%OUT%\obj\poly\\" poly\dd.c poly\eval.c poly\solve_quadratic.c poly\solve_cubic.c poly\zsolve_quadratic.c poly\zsolve_cubic.c poly\zsolve.c poly\zsolve_init.c poly\deriv.c || goto fail
if not exist "%OUT%\obj\qrng" mkdir "%OUT%\obj\qrng"
cl %GSLFLAGS% /Fo"%OUT%\obj\qrng\\" qrng\qrng.c qrng\niederreiter-2.c qrng\sobol.c qrng\halton.c qrng\reversehalton.c qrng\inline.c || goto fail
if not exist "%OUT%\obj\randist" mkdir "%OUT%\obj\randist"
cl %GSLFLAGS% /Fo"%OUT%\obj\randist\\" randist\bernoulli.c randist\beta.c randist\bigauss.c randist\binomial.c randist\cauchy.c randist\chisq.c randist\dirichlet.c randist\discrete.c randist\erlang.c randist\exponential.c randist\exppow.c randist\fdist.c randist\flat.c randist\gamma.c randist\gauss.c randist\gausszig.c randist\gausstail.c randist\geometric.c randist\gumbel.c randist\hyperg.c randist\laplace.c randist\levy.c randist\logarithmic.c randist\logistic.c randist\lognormal.c randist\multinomial.c randist\mvgauss.c randist\nbinomial.c randist\pareto.c randist\pascal.c randist\poisson.c randist\rayleigh.c randist\shuffle.c randist\sphere.c randist\tdist.c randist\weibull.c randist\landau.c randist\binomial_tpe.c randist\wishart.c || goto fail
if not exist "%OUT%\obj\rng" mkdir "%OUT%\obj\rng"
cl %GSLFLAGS% /Fo"%OUT%\obj\rng\\" rng\borosh13.c rng\cmrg.c rng\coveyou.c rng\default.c rng\file.c rng\fishman18.c rng\fishman20.c rng\fishman2x.c rng\gfsr4.c rng\knuthran2.c rng\knuthran.c rng\knuthran2002.c rng\lecuyer21.c rng\minstd.c rng\mrg.c rng\mt.c rng\r250.c rng\ran0.c rng\ran1.c rng\ran2.c rng\ran3.c rng\rand48.c rng\rand.c rng\random.c rng\randu.c rng\ranf.c rng\ranlux.c rng\ranlxd.c rng\ranlxs.c rng\ranmar.c rng\rng.c rng\slatec.c rng\taus.c rng\taus113.c rng\transputer.c rng\tt.c rng\types.c rng\uni32.c rng\uni.c rng\vax.c rng\waterman14.c rng\zuf.c rng\inline.c || goto fail
if not exist "%OUT%\obj\roots" mkdir "%OUT%\obj\roots"
cl %GSLFLAGS% /Fo"%OUT%\obj\roots\\" roots\bisection.c roots\brent.c roots\falsepos.c roots\aps.c roots\newton.c roots\secant.c roots\steffenson.c roots\convergence.c roots\fsolver.c roots\fdfsolver.c || goto fail
if not exist "%OUT%\obj\siman" mkdir "%OUT%\obj\siman"
cl %GSLFLAGS% /Fo"%OUT%\obj\siman\\" siman\siman.c || goto fail
if not exist "%OUT%\obj\sort" mkdir "%OUT%\obj\sort"
cl %GSLFLAGS% /Fo"%OUT%\obj\sort\\" sort\sort.c sort\sortind.c sort\sortvec.c sort\sortvecind.c sort\subset.c sort\subsetind.c || goto fail
if not exist "%OUT%\obj\specfunc" mkdir "%OUT%\obj\specfunc"
cl %GSLFLAGS% /Fo"%OUT%\obj\specfunc\\" specfunc\airy.c specfunc\airy_der.c specfunc\airy_zero.c specfunc\alf_P.c specfunc\atanint.c specfunc\bessel.c specfunc\bessel_I0.c specfunc\bessel_I1.c specfunc\bessel_In.c specfunc\bessel_Inu.c specfunc\bessel_J0.c specfunc\bessel_J1.c specfunc\bessel_Jn.c specfunc\bessel_Jnu.c specfunc\bessel_K0.c specfunc\bessel_K1.c specfunc\bessel_Kn.c specfunc\bessel_Knu.c specfunc\bessel_Y0.c specfunc\bessel_Y1.c specfunc\bessel_Yn.c specfunc\bessel_Ynu.c specfunc\bessel_amp_phase.c specfunc\bessel_i.c specfunc\bessel_j.c specfunc\bessel_k.c specfunc\bessel_olver.c specfunc\bessel_temme.c specfunc\bessel_y.c specfunc\bessel_zero.c specfunc\bessel_sequence.c specfunc\clausen.c specfunc\coulomb.c specfunc\coupling.c specfunc\coulomb_bound.c specfunc\dawson.c specfunc\debye.c specfunc\dilog.c specfunc\elementary.c specfunc\ellint.c specfunc\elljac.c specfunc\exp.c specfunc\expint.c specfunc\expint3.c specfunc\fermi_dirac.c specfunc\gegenbauer.c specfunc\gamma.c specfunc\hermite.c specfunc\hyperg_0F1.c specfunc\hyperg_2F0.c specfunc\hyperg_U.c specfunc\hyperg.c specfunc\inline.c specfunc\laguerre.c specfunc\lambert.c specfunc\legendre_H3d.c specfunc\legendre_P.c specfunc\legendre_Qn.c specfunc\legendre_con.c specfunc\legendre_poly.c specfunc\log.c specfunc\mathieu_angfunc.c specfunc\mathieu_charv.c specfunc\mathieu_coeff.c specfunc\mathieu_radfunc.c specfunc\mathieu_workspace.c specfunc\poch.c specfunc\pow_int.c specfunc\result.c specfunc\shint.c specfunc\sincos_pi.c specfunc\sinint.c specfunc\synchrotron.c specfunc\transport.c specfunc\trig.c specfunc\zeta.c || goto fail
if not exist "%OUT%\obj\movstat" mkdir "%OUT%\obj\movstat"
cl %GSLFLAGS% /Fo"%OUT%\obj\movstat\\" movstat\alloc.c movstat\apply.c movstat\fill.c movstat\funcacc.c movstat\madacc.c movstat\medacc.c movstat\mmacc.c movstat\movmad.c movstat\movmean.c movstat\movmedian.c movstat\movminmax.c movstat\movsum.c movstat\movSn.c movstat\movQn.c movstat\movqqr.c movstat\movvariance.c movstat\mvacc.c movstat\qnacc.c movstat\qqracc.c movstat\snacc.c movstat\sumacc.c || goto fail
if not exist "%OUT%\obj\rstat" mkdir "%OUT%\obj\rstat"
cl %GSLFLAGS% /Fo"%OUT%\obj\rstat\\" rstat\rstat.c rstat\rquantile.c rstat\wrstat.c || goto fail
if not exist "%OUT%\obj\statistics" mkdir "%OUT%\obj\statistics"
cl %GSLFLAGS% /Fo"%OUT%\obj\statistics\\" statistics\mean.c statistics\variance.c statistics\absdev.c statistics\skew.c statistics\kurtosis.c statistics\lag1.c statistics\p_variance.c statistics\minmax.c statistics\ttest.c statistics\mad.c statistics\median.c statistics\covariance.c statistics\quantiles.c statistics\select.c statistics\Sn.c statistics\Qn.c statistics\gastwirth.c statistics\trmean.c statistics\wmean.c statistics\wvariance.c statistics\wabsdev.c statistics\wskew.c statistics\wkurtosis.c || goto fail
if not exist "%OUT%\obj\sum" mkdir "%OUT%\obj\sum"
cl %GSLFLAGS% /Fo"%OUT%\obj\sum\\" sum\levin_u.c sum\levin_utrunc.c sum\work_u.c sum\work_utrunc.c || goto fail
if not exist "%OUT%\obj\sys" mkdir "%OUT%\obj\sys"
cl %GSLFLAGS% /Fo"%OUT%\obj\sys\\" sys\minmax.c sys\prec.c sys\hypot.c sys\coerce.c sys\invhyp.c sys\log1p.c sys\pow_int.c sys\infnan.c sys\fdiv.c sys\fcmp.c sys\ldfrexp.c || goto fail
if not exist "%OUT%\obj\vector" mkdir "%OUT%\obj\vector"
cl %GSLFLAGS% /Fo"%OUT%\obj\vector\\" vector\init.c vector\file.c vector\vector.c vector\copy.c vector\swap.c vector\prop.c vector\minmax.c vector\oper.c vector\reim.c vector\subvector.c vector\view.c || goto fail
if not exist "%OUT%\obj\cdf" mkdir "%OUT%\obj\cdf"
cl %GSLFLAGS% /Fo"%OUT%\obj\cdf\\" cdf\beta.c cdf\betainv.c cdf\cauchy.c cdf\cauchyinv.c cdf\chisq.c cdf\chisqinv.c cdf\exponential.c cdf\exponentialinv.c cdf\exppow.c cdf\fdist.c cdf\fdistinv.c cdf\flat.c cdf\flatinv.c cdf\gamma.c cdf\gammainv.c cdf\gauss.c cdf\gaussinv.c cdf\gumbel1.c cdf\gumbel1inv.c cdf\gumbel2.c cdf\gumbel2inv.c cdf\laplace.c cdf\laplaceinv.c cdf\logistic.c cdf\logisticinv.c cdf\lognormal.c cdf\lognormalinv.c cdf\pareto.c cdf\paretoinv.c cdf\rayleigh.c cdf\rayleighinv.c cdf\tdist.c cdf\tdistinv.c cdf\weibull.c cdf\weibullinv.c cdf\binomial.c cdf\poisson.c cdf\geometric.c cdf\nbinomial.c cdf\pascal.c cdf\hypergeometric.c || goto fail
if not exist "%OUT%\obj\wavelet" mkdir "%OUT%\obj\wavelet"
cl %GSLFLAGS% /Fo"%OUT%\obj\wavelet\\" wavelet\dwt.c wavelet\wavelet.c wavelet\bspline.c wavelet\daubechies.c wavelet\haar.c || goto fail
if not exist "%OUT%\obj\spmatrix" mkdir "%OUT%\obj\spmatrix"
cl %GSLFLAGS% /Fo"%OUT%\obj\spmatrix\\" spmatrix\compress.c spmatrix\copy.c spmatrix\file.c spmatrix\getset.c spmatrix\init.c spmatrix\minmax.c spmatrix\oper.c spmatrix\prop.c spmatrix\util.c spmatrix\swap.c || goto fail
if not exist "%OUT%\obj\spblas" mkdir "%OUT%\obj\spblas"
cl %GSLFLAGS% /Fo"%OUT%\obj\spblas\\" spblas\spdgemm.c spblas\spdgemv.c || goto fail
if not exist "%OUT%\obj\splinalg" mkdir "%OUT%\obj\splinalg"
cl %GSLFLAGS% /Fo"%OUT%\obj\splinalg\\" splinalg\itersolve.c splinalg\gmres.c || goto fail
if not exist "%OUT%\obj\utils" mkdir "%OUT%\obj\utils"
cl %GSLFLAGS% /Fo"%OUT%\obj\utils\\" utils\placeholder.c || goto fail
if not exist "%OUT%\obj\cblas" mkdir "%OUT%\obj\cblas"
cl %GSLFLAGS% /Fo"%OUT%\obj\cblas\\" cblas\sasum.c cblas\saxpy.c cblas\scasum.c cblas\scnrm2.c cblas\scopy.c cblas\sdot.c cblas\sdsdot.c cblas\sgbmv.c cblas\sgemm.c cblas\sgemv.c cblas\sger.c cblas\snrm2.c cblas\srot.c cblas\srotg.c cblas\srotm.c cblas\srotmg.c cblas\ssbmv.c cblas\sscal.c cblas\sspmv.c cblas\sspr.c cblas\sspr2.c cblas\sswap.c cblas\ssymm.c cblas\ssymv.c cblas\ssyr.c cblas\ssyr2.c cblas\ssyr2k.c cblas\ssyrk.c cblas\stbmv.c cblas\stbsv.c cblas\stpmv.c cblas\stpsv.c cblas\strmm.c cblas\strmv.c cblas\strsm.c cblas\strsv.c cblas\dasum.c cblas\daxpy.c cblas\dcopy.c cblas\ddot.c cblas\dgbmv.c cblas\dgemm.c cblas\dgemv.c cblas\dger.c cblas\dnrm2.c cblas\drot.c cblas\drotg.c cblas\drotm.c cblas\drotmg.c cblas\dsbmv.c cblas\dscal.c cblas\dsdot.c cblas\dspmv.c cblas\dspr.c cblas\dspr2.c cblas\dswap.c cblas\dsymm.c cblas\dsymv.c cblas\dsyr.c cblas\dsyr2.c cblas\dsyr2k.c cblas\dsyrk.c cblas\dtbmv.c cblas\dtbsv.c cblas\dtpmv.c cblas\dtpsv.c cblas\dtrmm.c cblas\dtrmv.c cblas\dtrsm.c cblas\dtrsv.c cblas\dzasum.c cblas\dznrm2.c cblas\caxpy.c cblas\ccopy.c cblas\cdotc_sub.c cblas\cdotu_sub.c cblas\cgbmv.c cblas\cgemm.c cblas\cgemv.c cblas\cgerc.c cblas\cgeru.c cblas\chbmv.c cblas\chemm.c cblas\chemv.c cblas\cher.c cblas\cher2.c cblas\cher2k.c cblas\cherk.c cblas\chpmv.c cblas\chpr.c cblas\chpr2.c cblas\cscal.c cblas\csscal.c cblas\cswap.c cblas\csymm.c cblas\csyr2k.c cblas\csyrk.c cblas\ctbmv.c cblas\ctbsv.c cblas\ctpmv.c cblas\ctpsv.c cblas\ctrmm.c cblas\ctrmv.c cblas\ctrsm.c cblas\ctrsv.c cblas\zaxpy.c cblas\zcopy.c cblas\zdotc_sub.c cblas\zdotu_sub.c cblas\zdscal.c cblas\zgbmv.c cblas\zgemm.c cblas\zgemv.c cblas\zgerc.c cblas\zgeru.c cblas\zhbmv.c cblas\zhemm.c cblas\zhemv.c cblas\zher.c cblas\zher2.c cblas\zher2k.c cblas\zherk.c cblas\zhpmv.c cblas\zhpr.c cblas\zhpr2.c cblas\zscal.c cblas\zswap.c cblas\zsymm.c cblas\zsyr2k.c cblas\zsyrk.c cblas\ztbmv.c cblas\ztbsv.c cblas\ztpmv.c cblas\ztpsv.c cblas\ztrmm.c cblas\ztrmv.c cblas\ztrsm.c cblas\ztrsv.c cblas\icamax.c cblas\idamax.c cblas\isamax.c cblas\izamax.c cblas\xerbla.c || goto fail
if not exist "%OUT%\obj\top" mkdir "%OUT%\obj\top"
cl %GSLFLAGS% /Fo"%OUT%\obj\top\\" version.c || goto fail
popd
dir /s /b "%OUT%\obj\*.obj" > "%OUT%\gslobjs.rsp"
lib /nologo /OUT:"%OUT%\gsl.lib" @"%OUT%\gslobjs.rsp" || exit /b 1
exit /b 0
:fail
popd
exit /b 1
