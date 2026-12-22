// D3Q19 LBM (BGK + Smagorinsky LES, Guo forcing for fans) + upwind scalar (VOC) transport.
// Reads mask.bin (uint8: 0 fluid,1 solid,2 open,3 fan) and run.txt; writes probes and slices.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdint.h>

static const int cx[19]={0,1,-1,0,0,0,0,1,-1,1,-1,1,-1,1,-1,0,0,0,0};
static const int cy[19]={0,0,0,1,-1,0,0,1,-1,-1,1,0,0,0,0,1,-1,1,-1};
static const int cz[19]={0,0,0,0,0,1,-1,0,0,0,0,1,-1,-1,1,1,-1,-1,1};
static const int op[19]={0,2,1,4,3,6,5,8,7,10,9,12,11,14,13,16,15,18,17};
static const float w[19]={1.f/3,1.f/18,1.f/18,1.f/18,1.f/18,1.f/18,1.f/18,
 1.f/36,1.f/36,1.f/36,1.f/36,1.f/36,1.f/36,1.f/36,1.f/36,1.f/36,1.f/36,1.f/36,1.f/36};

int NX,NY,NZ; long N;
#define ID(i,j,k) ((long)(k)*NX*NY+(long)(j)*NX+(i))

int main(int argc,char**argv){
  if(argc<2){fprintf(stderr,"usage: lbm DIR\n");return 1;}
  char path[512]; const char*dir=argv[1];
  snprintf(path,512,"%s/run.txt",dir); FILE*fr=fopen(path,"r"); if(!fr){perror("run");return 1;}
  double tau0,Cs,Qtarget,Dl; long nDev,nExp,nPur,every; int zslice,xslice,nprobe;
  fscanf(fr,"%d %d %d",&NX,&NY,&NZ);
  fscanf(fr,"%lf %lf %lf %lf",&tau0,&Cs,&Qtarget,&Dl);
  fscanf(fr,"%ld %ld %ld %ld",&nDev,&nExp,&nPur,&every);
  fscanf(fr,"%d %d %d",&zslice,&xslice,&nprobe);
  long *pr=malloc(sizeof(long)*(nprobe+1));
  for(int p=0;p<nprobe;p++){int a,b,c;fscanf(fr,"%d %d %d",&a,&b,&c);pr[p]=ID(a,b,c);}
  fclose(fr);
  N=(long)NX*NY*NZ;
  uint8_t*m=malloc(N); snprintf(path,512,"%s/mask.bin",dir); FILE*fm=fopen(path,"rb"); fread(m,1,N,fm); fclose(fm);
  float*f=malloc(sizeof(float)*19*N),*g=malloc(sizeof(float)*19*N);
  float*ux=calloc(N,4),*uy=calloc(N,4),*uz=calloc(N,4),*rh=malloc(4*N);
  float*c=calloc(N,4),*c2=calloc(N,4);
  long*nb=malloc(sizeof(long)*N); // inward neighbour for open cells
  for(long n=0;n<N;n++){rh[n]=1;for(int q=0;q<19;q++)f[q*N+n]=w[q];nb[n]=n;}
  // inward neighbour: first non-open fluid neighbour
  for(int k=0;k<NZ;k++)for(int j=0;j<NY;j++)for(int i=0;i<NX;i++){long n=ID(i,j,k); if(m[n]!=2)continue;
    for(int q=1;q<7;q++){int a=i+cx[q],b=j+cy[q],e=k+cz[q]; if(a<0||b<0||e<0||a>=NX||b>=NY||e>=NZ)continue; long t=ID(a,b,e); if(m[t]==0||m[t]==3){nb[n]=t;break;}}}
  long nfan=0; for(long n=0;n<N;n++) if(m[n]==3) nfan++;
  double F=2e-3; // body force per cell (lattice), +y
  snprintf(path,512,"%s/probes.bin",dir); FILE*fp=fopen(path,"wb");
  snprintf(path,512,"%s/slices.bin",dir); FILE*fs=fopen(path,"wb");
  snprintf(path,512,"%s/log.txt",dir); FILE*fl=fopen(path,"w");
  int scalarOnly = (argc>2 && strcmp(argv[2],"scalar")==0);
  if(scalarOnly){ snprintf(path,512,"%s/field.bin",dir); FILE*fz=fopen(path,"rb"); fread(ux,4,N,fz);fread(uy,4,N,fz);fread(uz,4,N,fz);fread(rh,4,N,fz);fclose(fz); }
  long nTot=nDev+nExp+nPur; double tau0inv=1.0/tau0; (void)tau0inv;
  for(long t=0;t<nTot;t++){
    float camb = (t>=nDev && t<nDev+nExp)?1.f:0.f;
    double qsum=0;
    if(scalarOnly && t<nDev) continue;
    if(!scalarOnly){
    #pragma omp parallel for schedule(static) reduction(+:qsum)
    for(int k=0;k<NZ;k++)for(int j=0;j<NY;j++)for(int i=0;i<NX;i++){
      long n=ID(i,j,k); uint8_t ty=m[n];
      if(ty==1) continue;
      float fl_[19];
      for(int q=0;q<19;q++){int a=i-cx[q],b=j-cy[q],e=k-cz[q];
        if(a<0||b<0||e<0||a>=NX||b>=NY||e>=NZ){fl_[q]=f[op[q]*N+n];continue;}
        long s=ID(a,b,e); fl_[q]=(m[s]==1)?f[op[q]*N+n]:f[q*N+s];}
      float r=0,jx=0,jy=0,jz=0;
      for(int q=0;q<19;q++){r+=fl_[q];jx+=fl_[q]*cx[q];jy+=fl_[q]*cy[q];jz+=fl_[q]*cz[q];}
      float Fy=(ty==3)?(float)F:0.f;
      float vx,vy,vz;
      if(ty==2){ r=1.f; long s=nb[n]; vx=ux[s];vy=uy[s];vz=uz[s]; {float um=sqrtf(vx*vx+vy*vy+vz*vz); if(um>0.05f){float sc=0.05f/um; vx*=sc;vy*=sc;vz*=sc;}}
        float u2=vx*vx+vy*vy+vz*vz;
        for(int q=0;q<19;q++){float cu=cx[q]*vx+cy[q]*vy+cz[q]*vz; g[q*N+n]=w[q]*r*(1+3*cu+4.5f*cu*cu-1.5f*u2);}
        ux[n]=vx;uy[n]=vy;uz[n]=vz;rh[n]=r; continue; }
      (void)0;
      vx=jx/r; vy=(jy+0.5f*Fy)/r; vz=jz/r;
      if(ty==3) qsum+=vy;
      float u2=vx*vx+vy*vy+vz*vz; float feq[19];
      float Pxx=0,Pyy=0,Pzz=0,Pxy=0,Pxz=0,Pyz=0;
      for(int q=0;q<19;q++){float cu=cx[q]*vx+cy[q]*vy+cz[q]*vz; feq[q]=w[q]*r*(1+3*cu+4.5f*cu*cu-1.5f*u2);
        float d=fl_[q]-feq[q]; Pxx+=d*cx[q]*cx[q];Pyy+=d*cy[q]*cy[q];Pzz+=d*cz[q]*cz[q];Pxy+=d*cx[q]*cy[q];Pxz+=d*cx[q]*cz[q];Pyz+=d*cy[q]*cz[q];}
      float Pm=sqrtf(Pxx*Pxx+Pyy*Pyy+Pzz*Pzz+2*(Pxy*Pxy+Pxz*Pxz+Pyz*Pyz));
      float tau=0.5f*((float)tau0+sqrtf((float)(tau0*tau0)+18.f*1.41421356f*(float)(Cs*Cs)*Pm/r));
      float om=1.f/tau;
      for(int q=0;q<19;q++){
        float S=0; if(Fy!=0){float cu=cx[q]*vx+cy[q]*vy+cz[q]*vz; S=(1-0.5f*om)*w[q]*(3*(cy[q]-vy)+9*cu*cy[q])*Fy;}
        g[q*N+n]=fl_[q]-om*(fl_[q]-feq[q])+S;}
      ux[n]=vx;uy[n]=vy;uz[n]=vz;rh[n]=r;
    }
    float*tmp=f;f=g;g=tmp;
    }
    // fan controller: Q_lat = mean uy over fan cells
    double qmean=qsum/(nfan>0?nfan:1);
    if(t%50==0){ F+= 3e-3*(Qtarget-qmean); if(F<0)F=0; }
    // scalar: only after development
    if(t>=nDev){
      #pragma omp parallel for schedule(static)
      for(int k=0;k<NZ;k++)for(int j=0;j<NY;j++)for(int i=0;i<NX;i++){
        long n=ID(i,j,k); uint8_t ty=m[n];
        if(ty==1){c2[n]=0;continue;}
        if(ty==2){ long s=nb[n]; float un = (float)( (s!=n)? ( ((s%NX)-i)*ux[s] + (((s/NX)%NY)-j)*uy[s] + ((s/((long)NX*NY))-k)*uz[s]) : 0);
          c2[n] = (un<0)? c[s] : camb; continue; } // un<0: flow leaving domain through this cell
        float cn=c[n], acc=0;
        for(int q=1;q<7;q++){int a=i+cx[q],b=j+cy[q],e=k+cz[q];
          if(a<0||b<0||e<0||a>=NX||b>=NY||e>=NZ)continue; long s=ID(a,b,e); if(m[s]==1)continue;
          float uf = 0.5f*((cx[q]?ux[n]+ux[s]:0)*cx[q] + (cy[q]?uy[n]+uy[s]:0)*cy[q] + (cz[q]?uz[n]+uz[s]:0)*cz[q]);
          float flux = uf>0? uf*cn : uf*c[s];
          acc += -flux + uf*cn + (float)Dl*(c[s]-cn);}
        c2[n]=cn+acc; }
      float*tc=c;c=c2;c2=tc;
    }
    // output
    if(t>=nDev){
      for(int p=0;p<nprobe;p++){long n=pr[p]; float v[5]={c[n],ux[n],uy[n],uz[n],rh[n]}; fwrite(v,4,5,fp);}
      if((t-nDev)%every==0){
        for(int j=0;j<NY;j++)for(int i=0;i<NX;i++){long n=ID(i,j,zslice); float v[3]={c[n],ux[n],uy[n]}; fwrite(v,4,3,fs);}
        for(int k=0;k<NZ;k++)for(int j=0;j<NY;j++){long n=ID(xslice,j,k); float v[3]={c[n],uy[n],uz[n]}; fwrite(v,4,3,fs);}
      }
    }
    if(t%1000==0){ double umax=0; long nmax=0; for(long n=0;n<N;n++){ if(m[n]==1)continue; double u=sqrt(ux[n]*ux[n]+uy[n]*uy[n]+uz[n]*uz[n]); if(u>umax){umax=u;nmax=n;} if(!(u<10.0)){fprintf(fl,"NAN at %ld\n",t);fclose(fl);return 2;} }
      fprintf(fl,"%ld F=%.3e qfan=%.5f umax=%.4f at %ld,%ld,%ld type %d\n",t,F,qmean,umax,nmax%NX,(nmax/NX)%NY,nmax/((long)NX*NY),m[nmax]); fflush(fl);}
  }
  // final steady field: mean speed and the full velocity field at the end
  if(!scalarOnly){ snprintf(path,512,"%s/field.bin",dir); FILE*ff=fopen(path,"wb");
  fwrite(ux,4,N,ff);fwrite(uy,4,N,ff);fwrite(uz,4,N,ff);fwrite(rh,4,N,ff); fclose(ff);}
  fclose(fp);fclose(fs);fprintf(fl,"done\n");fclose(fl);
  return 0;
}
